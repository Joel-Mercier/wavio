import axios from "axios";
import { getNoBackupStorage } from "@/config/storage";
import { backgroundSleep } from "@/services/backgroundTimer";
import { reportError } from "@/services/errorReporting";
import listenBrainzApiInstance from "@/services/listenBrainz";
import { normalizeSearchText } from "@/services/searchText";
import {
  LISTENBRAINZ_DEFAULT_BASE_URL,
  useListenBrainzBase,
} from "@/stores/listenBrainz";

// ListenBrainz's popularity data, used to rank an artist's top songs on servers
// that have no popularity source of their own. Every failure resolves to `null`
// (or the last good answer) so the caller can fall back to play counts; nothing
// here throws.
//
// The API rules this module follows (docs/users/api/index.rst upstream):
// - at most one call per second per client, and the X-RateLimit-* headers are
//   authoritative: a 429 or an exhausted window blocks every call until it resets;
// - a User-Agent naming the app and a contact, which the shared instance sends;
// - the popularity endpoints answer 401 without a valid user token since
//   2026-08 ("bad actors and AI scrapers"), so nothing is ever sent anonymously,
//   and a token for a self-hosted ListenBrainz-compatible server is never sent
//   to api.listenbrainz.org.
// When MetaBrainz's bot filter is up it answers HTTP 200 with an HTML challenge
// page, so a body is only trusted once it has the expected JSON shape.

export type RankedRecording = { mbid: string; titleKey: string };
export type RecordingCredit = { mbid: string; name: string };

type CachedEntry<T> = { at: number; data: T };

const STORAGE_ID = "listenBrainzPopularity";
const ARTIST_INDEX_KEY = "index:artists";
const RECORDING_INDEX_KEY = "index:recordings";
const MAX_CACHED_ARTISTS = 300;
const MAX_CACHED_RECORDINGS = 1500;
const MAX_RANKED_RECORDINGS = 250;
const MAX_CREDIT_LOOKUP = 25;

const DAY_MS = 24 * 60 * 60 * 1000;
const FRESH_MS = 7 * DAY_MS;
const KEEP_MS = 30 * DAY_MS;
const REQUEST_TIMEOUT_MS = 6000;
const DEFAULT_RATE_LIMIT_WAIT_MS = 60_000;
const EDGE_BLOCK_MS = 60 * 60 * 1000;
const ARTIST_FAILURE_BACKOFF_MS = 30 * 60 * 1000;

const MIN_REQUEST_INTERVAL_MS = 1000;
const REQUEST_JITTER_MS = 150;
const MBID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let requestChain: Promise<unknown> = Promise.resolve();
let lastRequestAt = 0;
let blockedUntil = 0;
let rejectedToken: string | null = null;
let reportedEdgeBlock = false;
const failedArtists = new Map<string, number>();
const inFlight = new Map<string, Promise<RankedRecording[] | null>>();

const storage = () => getNoBackupStorage(STORAGE_ID);

const REMASTER_SUFFIX =
  /\s*(?:[([][^)\]]*\bremaster(?:ed)?\b[^)\]]*[)\]]|-\s*(?:\d{4}\s+)?remaster(?:ed)?(?:\s+\d{4})?(?:\s+version)?\s*$)/gi;

export function recordingTitleKey(title: string): string {
  return normalizeSearchText(title.replace(REMASTER_SUFFIX, ""));
}

const now = () => Date.now();

/**
 * The token to send, or null when the feature can't run: not connected, a
 * custom ListenBrainz server configured, or a token api.listenbrainz.org has
 * already rejected this session.
 */
// A token validated again in settings gets another chance this session.
export function forgetRejectedPopularityToken(): void {
  rejectedToken = null;
}

export function popularityToken(): string | null {
  const { token, userName, baseUrl } = useListenBrainzBase.getState();
  if (!token || userName === null) return null;
  if (baseUrl.replace(/\/+$/, "") !== LISTENBRAINZ_DEFAULT_BASE_URL) {
    return null;
  }
  if (token === rejectedToken) return null;
  return token;
}

function readEntry<T>(key: string): CachedEntry<T> | null {
  try {
    const raw = storage().getString(key);
    if (!raw) return null;
    const entry = JSON.parse(raw) as CachedEntry<T>;
    if (typeof entry?.at !== "number" || now() - entry.at > KEEP_MS) {
      return null;
    }
    return entry;
  } catch {
    return null;
  }
}

function writeEntry<T>(
  key: string,
  data: T,
  indexKey: string,
  maxEntries: number,
): void {
  try {
    const store = storage();
    const at = now();
    store.set(key, JSON.stringify({ at, data } satisfies CachedEntry<T>));
    let index: Record<string, number> = {};
    try {
      index = JSON.parse(store.getString(indexKey) ?? "{}");
    } catch {
      index = {};
    }
    index[key] = at;
    const keys = Object.keys(index);
    if (keys.length > maxEntries) {
      keys
        .sort((a, b) => (index[a] ?? 0) - (index[b] ?? 0))
        .slice(0, keys.length - maxEntries)
        .forEach((evicted) => {
          store.remove(evicted);
          delete index[evicted];
        });
    }
    store.set(indexKey, JSON.stringify(index));
  } catch {
    // A cache write failing only costs a refetch next time.
  }
}

const isFresh = (entry: CachedEntry<unknown>) => now() - entry.at <= FRESH_MS;

function headerNumber(
  headers: Record<string, unknown> | undefined,
  name: string,
): number | undefined {
  const value = Number(headers?.[name]);
  return Number.isFinite(value) ? value : undefined;
}

function noteRateLimit(headers: Record<string, unknown> | undefined): void {
  if (headerNumber(headers, "x-ratelimit-remaining") !== 0) return;
  const resetIn = headerNumber(headers, "x-ratelimit-reset-in");
  blockedUntil = Math.max(
    blockedUntil,
    now() + (resetIn != null ? resetIn * 1000 : DEFAULT_RATE_LIMIT_WAIT_MS),
  );
}

class UnexpectedBodyError extends Error {
  constructor(endpoint: string) {
    super(`ListenBrainz ${endpoint} answered without a JSON body`);
    this.name = "UnexpectedBodyError";
  }
}

class RateLimitWindowError extends Error {
  constructor() {
    super("ListenBrainz rate limit window");
    this.name = "RateLimitWindowError";
  }
}

const isBlocked = () => now() < blockedUntil;

export const isMbid = (value: string | undefined): value is string =>
  !!value && MBID.test(value);

// Requests run one at a time, each starting at least a second after the last.
// The wait is a background timer: the car session resolves top songs with no
// Activity resumed, where a JS setTimeout never fires.
function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const result = requestChain.then(async () => {
    const wait =
      lastRequestAt +
      MIN_REQUEST_INTERVAL_MS +
      Math.random() * REQUEST_JITTER_MS -
      now();
    if (wait > 0) await backgroundSleep(wait);
    lastRequestAt = now();
    return task();
  });
  requestChain = result.catch(() => undefined);
  return result;
}

async function listenBrainzGet(
  path: string,
  token: string,
  params?: Record<string, string>,
): Promise<unknown> {
  return enqueue(async () => {
    if (isBlocked()) throw new RateLimitWindowError();
    const rsp = await listenBrainzApiInstance.get(path, {
      baseURL: LISTENBRAINZ_DEFAULT_BASE_URL,
      headers: { Authorization: `Token ${token}`, Accept: "application/json" },
      params,
      timeout: REQUEST_TIMEOUT_MS,
    });
    noteRateLimit(rsp.headers as Record<string, unknown>);
    return rsp.data;
  });
}

type FailureKind = "badRequest" | "transient" | "blocked";

function classifyFailure(
  error: unknown,
  token: string,
  endpoint: string,
): FailureKind {
  if (error instanceof RateLimitWindowError) return "blocked";
  const edgeBlock = () => {
    blockedUntil = Math.max(blockedUntil, now() + EDGE_BLOCK_MS);
    if (!reportedEdgeBlock) {
      reportedEdgeBlock = true;
      reportError(error, { area: "api", api: "listenbrainz", endpoint });
    }
    return "blocked" as const;
  };
  if (error instanceof UnexpectedBodyError) return edgeBlock();
  if (!axios.isAxiosError(error) || !error.response) return "transient";
  const { status, headers } = error.response;
  if (status === 400) return "badRequest";
  // ListenBrainz itself answers a bad token with 401; a 403 comes from the
  // MetaBrainz edge, which says nothing about the token.
  if (status === 401) {
    rejectedToken = token;
    return "blocked";
  }
  if (status === 403) return edgeBlock();
  if (status === 429) {
    const resetIn = headerNumber(
      headers as Record<string, unknown>,
      "x-ratelimit-reset-in",
    );
    blockedUntil = Math.max(
      blockedUntil,
      now() + (resetIn != null ? resetIn * 1000 : DEFAULT_RATE_LIMIT_WAIT_MS),
    );
    return "blocked";
  }
  if (status < 500) {
    reportError(error, { area: "api", api: "listenbrainz", endpoint, status });
  }
  return "transient";
}

function parseTopRecordings(body: unknown): RankedRecording[] {
  if (!Array.isArray(body)) {
    throw new UnexpectedBodyError("top-recordings-for-artist");
  }
  const ranked: RankedRecording[] = [];
  const seen = new Set<string>();
  for (const row of body) {
    const mbid = (row as { recording_mbid?: unknown })?.recording_mbid;
    const name = (row as { recording_name?: unknown })?.recording_name;
    if (typeof mbid !== "string" || seen.has(mbid)) continue;
    seen.add(mbid);
    ranked.push({
      mbid,
      titleKey: typeof name === "string" ? recordingTitleKey(name) : "",
    });
    if (ranked.length >= MAX_RANKED_RECORDINGS) break;
  }
  return ranked;
}

/**
 * The artist's recordings ordered by worldwide listen count, trimmed to the top
 * MAX_RANKED_RECORDINGS. `null` when there is no answer to give — including
 * every failure. A stale cached answer (up to 30 days) beats none, so it is
 * returned whenever a refresh can't happen.
 *
 * `allowFetch: false` reads the cache only, for callers that walk many artists
 * at once and must not queue a request per artist at one per second.
 */
export async function getArtistTopRecordings(
  artistMbid: string,
  { allowFetch }: { allowFetch: boolean },
): Promise<RankedRecording[] | null> {
  if (!isMbid(artistMbid)) return null;
  const key = `artist:${artistMbid}`;
  const cached = readEntry<RankedRecording[]>(key);
  if (cached && isFresh(cached)) return cached.data;
  const stale = cached?.data ?? null;

  const token = popularityToken();
  if (!allowFetch || !token || isBlocked()) return stale;
  if ((failedArtists.get(artistMbid) ?? 0) > now()) return stale;

  const pending = inFlight.get(artistMbid);
  if (pending) return pending;

  const endpoint = "popularity/top-recordings-for-artist";
  const request = (async () => {
    const startedAt = now();
    try {
      const body = await listenBrainzGet(
        `/1/popularity/top-recordings-for-artist/${encodeURIComponent(artistMbid)}`,
        token,
      );
      const ranked = parseTopRecordings(body);
      writeEntry(key, ranked, ARTIST_INDEX_KEY, MAX_CACHED_ARTISTS);
      failedArtists.delete(artistMbid);
      if (__DEV__) {
        console.log(
          `[lb-popularity] ${artistMbid} ok ${now() - startedAt}ms recordings=${ranked.length}`,
        );
      }
      return ranked;
    } catch (error) {
      const kind = classifyFailure(error, token, endpoint);
      if (kind === "badRequest") {
        writeEntry(key, [], ARTIST_INDEX_KEY, MAX_CACHED_ARTISTS);
        return [];
      }
      if (kind === "transient") {
        failedArtists.set(artistMbid, now() + ARTIST_FAILURE_BACKOFF_MS);
      }
      if (__DEV__) {
        const status = axios.isAxiosError(error)
          ? (error.response?.status ?? error.code)
          : (error as Error)?.name;
        console.log(
          `[lb-popularity] ${artistMbid} failed ${now() - startedAt}ms ${kind} ${status} stale=${stale != null}`,
        );
      }
      return stale;
    } finally {
      inFlight.delete(artistMbid);
    }
  })();
  inFlight.set(artistMbid, request);
  return request;
}

/**
 * The credited artists of each recording, for servers that know a track's
 * recording MBID but not its artist's (the local library, most plain
 * OpenSubsonic servers). Recordings missing from the answer map to nothing.
 */
export async function getRecordingCredits(
  recordingMbids: string[],
): Promise<Map<string, RecordingCredit[]>> {
  const credits = new Map<string, RecordingCredit[]>();
  const missing: string[] = [];
  for (const mbid of recordingMbids
    .filter(isMbid)
    .slice(0, MAX_CREDIT_LOOKUP)) {
    const cached = readEntry<RecordingCredit[]>(`recording:${mbid}`);
    if (cached) credits.set(mbid, cached.data);
    else missing.push(mbid);
  }
  const token = popularityToken();
  if (missing.length === 0 || !token || isBlocked()) return credits;

  const endpoint = "metadata/recording";
  try {
    const body = await listenBrainzGet("/1/metadata/recording/", token, {
      recording_mbids: missing.join(","),
      inc: "artist",
    });
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new UnexpectedBodyError(endpoint);
    }
    for (const mbid of missing) {
      const artists = (
        body as Record<
          string,
          { artist?: { artists?: { artist_mbid?: unknown; name?: unknown }[] } }
        >
      )[mbid]?.artist?.artists;
      const parsed: RecordingCredit[] = Array.isArray(artists)
        ? artists.flatMap((artist) =>
            typeof artist?.artist_mbid === "string"
              ? [
                  {
                    mbid: artist.artist_mbid,
                    name: typeof artist.name === "string" ? artist.name : "",
                  },
                ]
              : [],
          )
        : [];
      credits.set(mbid, parsed);
      writeEntry(
        `recording:${mbid}`,
        parsed,
        RECORDING_INDEX_KEY,
        MAX_CACHED_RECORDINGS,
      );
    }
  } catch (error) {
    classifyFailure(error, token, endpoint);
  }
  return credits;
}

export function __resetPopularityStateForTests(): void {
  requestChain = Promise.resolve();
  lastRequestAt = 0;
  blockedUntil = 0;
  rejectedToken = null;
  reportedEdgeBlock = false;
  failedArtists.clear();
  inFlight.clear();
}
