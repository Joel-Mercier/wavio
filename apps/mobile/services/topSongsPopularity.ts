import { queryClient } from "@/config/queryClient";
import { getArtist, getArtistSongs } from "@/services/backend/browsing";
import {
  clearBackgroundTimer,
  setBackgroundTimeout,
} from "@/services/backgroundTimer";
import { reportError } from "@/services/errorReporting";
import {
  getArtistTopRecordings,
  getRecordingCredits,
  isMbid,
  type RankedRecording,
  type RecordingCredit,
  recordingTitleKey,
} from "@/services/listenBrainz/popularity";
import type { Child } from "@/services/openSubsonic/types";
import { normalizeSearchText } from "@/services/searchText";

// Top songs ranked by ListenBrainz's worldwide listen counts, for servers with
// no popularity source of their own (Jellyfin, plain OpenSubsonic, the
// on-device libraries). Resolves to null whenever it has nothing better than
// the server's own answer, and never throws: services/topSongs.ts then runs the
// play-count path exactly as if this didn't exist.

export type PopularityMode = "fetch" | "cachedOnly";

const DEFAULT_COUNT = 50;
const DEFAULT_BUDGET_MS = 6000;
const MAX_ARTIST_SONG_PAGES = 4;
const CACHED_ONLY_SONG_PAGES = 1;
const ARTIST_SONGS_PAGE_SIZE = 500;
const CREDIT_SAMPLE_SIZE = 5;

async function fetchArtistSongs(
  id: string,
  maxPages: number,
): Promise<Child[]> {
  const songs: Child[] = [];
  let cursor: number | undefined = 0;
  for (let page = 0; page < maxPages && cursor !== undefined; page++) {
    const rsp = await getArtistSongs(id, {
      cursor,
      size: ARTIST_SONGS_PAGE_SIZE,
    });
    songs.push(...(rsp.artistSongs?.song ?? []));
    cursor = rsp.nextCursor;
  }
  return songs;
}

/**
 * The artist MBID the sampled recordings agree on. A credit named like the
 * artist wins; otherwise only an artist credited on every sampled recording
 * counts, so a featured guest on one track can't be mistaken for the artist.
 */
export function pickArtistMbid(
  credits: RecordingCredit[][],
  artistName: string,
): string | null {
  const sampled = credits.filter((list) => list.length > 0);
  if (sampled.length === 0) return null;
  const wanted = normalizeSearchText(artistName);
  const tally = new Map<string, { count: number; named: boolean }>();
  for (const list of sampled) {
    for (const mbid of new Set(list.map((credit) => credit.mbid))) {
      const named = list.some(
        (credit) =>
          credit.mbid === mbid &&
          wanted.length > 0 &&
          normalizeSearchText(credit.name) === wanted,
      );
      const entry = tally.get(mbid) ?? { count: 0, named: false };
      tally.set(mbid, { count: entry.count + 1, named: entry.named || named });
    }
  }
  const byCount = [...tally.entries()].sort((a, b) => b[1].count - a[1].count);
  const named = byCount.find(([, entry]) => entry.named);
  if (named) return named[0];
  const everywhere = byCount.filter(
    ([, entry]) => entry.count === sampled.length,
  );
  return everywhere.length === 1 ? everywhere[0][0] : null;
}

async function deriveArtistMbid(
  songs: Child[],
  artistName: string,
): Promise<string | null> {
  const sample = [
    ...new Set(
      songs
        .map((song) => song.musicBrainzId?.toLowerCase())
        .filter((mbid): mbid is string => isMbid(mbid)),
    ),
  ]
    .sort()
    .slice(0, CREDIT_SAMPLE_SIZE);
  if (sample.length === 0) return null;
  const credits = await getRecordingCredits(sample);
  return pickArtistMbid(
    sample.map((mbid) => credits.get(mbid) ?? []),
    artistName,
  );
}

type Candidate = {
  song: Child;
  index: number;
  rank: number | undefined;
  exact: boolean;
  titleKey: string;
  mbid: string | undefined;
  ownAlbum: boolean;
};

const byPlayCount = (a: Candidate, b: Candidate) =>
  (b.song.playCount ?? 0) - (a.song.playCount ?? 0) || a.index - b.index;

// Among copies of one song, the one to show: an exact recording match, then the
// artist's own album over a compilation, then the copy played most, then the
// earliest release.
const preferredCopy = (a: Candidate, b: Candidate) =>
  Number(b.exact) - Number(a.exact) ||
  Number(b.ownAlbum) - Number(a.ownAlbum) ||
  (b.song.playCount ?? 0) - (a.song.playCount ?? 0) ||
  (a.song.year ?? Number.MAX_SAFE_INTEGER) -
    (b.song.year ?? Number.MAX_SAFE_INTEGER) ||
  a.index - b.index;

/**
 * Orders the artist's songs by ListenBrainz rank, one copy per song, then fills
 * up to `count` with the rest by play count. Recording MBIDs match exactly; a
 * normalized title is the fallback for songs whose MBID isn't in the ranking.
 * Null when nothing matched, so the caller keeps the server's own order.
 */
export function orderByPopularity(
  songs: Child[],
  ranking: RankedRecording[],
  { artistName, count = DEFAULT_COUNT }: { artistName: string; count?: number },
): Child[] | null {
  const rankByMbid = new Map<string, number>();
  const rankByTitle = new Map<string, number>();
  ranking.forEach((recording, rank) => {
    const mbid = recording.mbid.toLowerCase();
    if (!rankByMbid.has(mbid)) rankByMbid.set(mbid, rank);
    if (recording.titleKey && !rankByTitle.has(recording.titleKey)) {
      rankByTitle.set(recording.titleKey, rank);
    }
  });

  const wantedArtist = normalizeSearchText(artistName);
  const candidates: Candidate[] = songs.map((song, index) => {
    const mbid = song.musicBrainzId?.toLowerCase();
    const titleKey = recordingTitleKey(song.title ?? "");
    const mbidRank = mbid ? rankByMbid.get(mbid) : undefined;
    const titleRank = titleKey ? rankByTitle.get(titleKey) : undefined;
    return {
      song,
      index,
      rank: mbidRank ?? titleRank,
      exact: mbidRank !== undefined,
      titleKey,
      mbid,
      ownAlbum:
        wantedArtist.length > 0 &&
        normalizeSearchText(song.displayAlbumArtist ?? song.artist ?? "") ===
          wantedArtist,
    };
  });

  const placedTitles = new Set<string>();
  const placedMbids = new Set<string>();
  const placedIds = new Set<string>();
  const result: Child[] = [];
  const place = (candidate: Candidate): boolean => {
    if (placedIds.has(candidate.song.id)) return false;
    if (candidate.titleKey && placedTitles.has(candidate.titleKey)) {
      return false;
    }
    if (candidate.mbid && placedMbids.has(candidate.mbid)) return false;
    placedIds.add(candidate.song.id);
    if (candidate.titleKey) placedTitles.add(candidate.titleKey);
    if (candidate.mbid) placedMbids.add(candidate.mbid);
    result.push(candidate.song);
    return true;
  };

  const ranked = candidates
    .filter((candidate) => candidate.rank !== undefined)
    .sort(
      (a, b) =>
        (a.rank ?? 0) - (b.rank ?? 0) ||
        Number(b.exact) - Number(a.exact) ||
        preferredCopy(a, b),
    );
  if (ranked.length === 0) return null;
  for (const candidate of ranked) {
    if (result.length >= count) break;
    place(candidate);
  }

  const rest = candidates
    .filter((candidate) => candidate.rank === undefined)
    .sort(byPlayCount);
  for (const candidate of rest) {
    if (result.length >= count) break;
    place(candidate);
  }
  return result;
}

async function rank(
  id: string,
  count: number | undefined,
  mode: PopularityMode,
): Promise<Child[] | null> {
  const allowFetch = mode === "fetch";
  // The artist screen's useArtist shares this key, so there it costs nothing.
  const artistRsp = queryClient.fetchQuery({
    queryKey: ["artist", id],
    queryFn: () => getArtist(id),
  });
  // Cache-only callers walk many artists, so they skip the song listing (an
  // album fan-out on plain Subsonic) unless a cached ranking makes it useful,
  // and then read only its first page.
  const songsRsp = allowFetch
    ? fetchArtistSongs(id, MAX_ARTIST_SONG_PAGES)
    : null;
  songsRsp?.catch(() => undefined);

  const artist = (await artistRsp)?.artist;
  const artistName = artist?.name ?? "";
  const ownMbid = artist?.musicBrainzId?.toLowerCase();
  if (!allowFetch && !isMbid(ownMbid)) return null;

  const ownRanking = isMbid(ownMbid)
    ? getArtistTopRecordings(ownMbid, { allowFetch })
    : null;
  if (!allowFetch && !(await ownRanking)?.length) return null;

  const songs = await (songsRsp ??
    fetchArtistSongs(id, CACHED_ONLY_SONG_PAGES));
  if (songs.length === 0) return null;
  const derivedMbid = ownRanking
    ? null
    : await deriveArtistMbid(songs, artistName);
  const ranking = ownRanking
    ? await ownRanking
    : derivedMbid
      ? await getArtistTopRecordings(derivedMbid, { allowFetch })
      : null;
  if (!ranking || ranking.length === 0) return null;
  return orderByPopularity(songs, ranking, { artistName, count });
}

// A ranking that missed its budget is handed to the refetch it triggers, which
// would otherwise rank again and, on a server that is always that slow, miss
// the budget again and refetch forever.
const LATE_RESULT_TTL_MS = 60_000;
const lateResults = new Map<string, { at: number; songs: Child[] }>();

function takeLateResult(key: string): Child[] | null {
  const late = lateResults.get(key);
  if (!late) return null;
  lateResults.delete(key);
  return Date.now() - late.at <= LATE_RESULT_TTL_MS ? late.songs : null;
}

// The artist's topSongs queries (useTopSongs' key), so a ranking that missed
// its budget replaces the play-count list the screen fell back to.
function refreshTopSongsQueries(id: string): void {
  void queryClient.invalidateQueries({
    predicate: ({ queryKey }) =>
      queryKey[0] === "topSongs" &&
      (queryKey[1] as { id?: unknown } | undefined)?.id === id,
  });
}

export async function rankTopSongsByPopularity({
  id,
  count,
  mode,
  budgetMs = DEFAULT_BUDGET_MS,
}: {
  id: string;
  count?: number;
  mode: PopularityMode;
  budgetMs?: number;
}): Promise<Child[] | null> {
  const lateKey = `${id}:${count ?? DEFAULT_COUNT}`;
  const late = takeLateResult(lateKey);
  if (late) return late;

  let timer: ReturnType<typeof setBackgroundTimeout> | undefined;
  let missedBudget = false;
  const ranking = rank(id, count, mode).catch((error) => {
    reportError(error, { area: "api", endpoint: "topSongsByPopularity" });
    return null;
  });
  void ranking.then((ranked) => {
    if (!missedBudget || !ranked?.length) return;
    lateResults.set(lateKey, { at: Date.now(), songs: ranked });
    refreshTopSongsQueries(id);
  });
  // Past the budget the caller falls back to play counts; a request already in
  // flight still lands in the cache for the next visit.
  const budget = new Promise<null>((resolve) => {
    timer = setBackgroundTimeout(() => {
      missedBudget = true;
      resolve(null);
    }, budgetMs);
  });
  try {
    return await Promise.race([ranking, budget]);
  } finally {
    if (timer !== undefined) clearBackgroundTimer(timer);
  }
}
