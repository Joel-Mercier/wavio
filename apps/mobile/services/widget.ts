import { DeviceEventEmitter, NativeModules, Platform } from "react-native";
import { getColors } from "react-native-image-colors";
import {
  getPlaybackSnapshot,
  subscribePlaybackState,
} from "@/hooks/player/playbackSnapshot";
import { reportError } from "@/services/errorReporting";
import {
  subscribeEnabledFeatures,
  visibleRecentPlays,
} from "@/services/features";
import {
  cachedArtworkUri,
  ensureArtworkCached,
} from "@/services/lockScreenArtwork";
import { subscribeEffectiveOnline } from "@/services/network";
import {
  configurePlayback,
  skipNext,
  skipPrevious,
  togglePlayPause,
} from "@/services/player";
import {
  authHeadersForUrl,
  customHeaderHostMap,
  requestHeadersForUrl,
  subscribeCustomHeaders,
} from "@/services/serverHeaders";
import { hydratePlaybackStores } from "@/services/startupHydration";
import { currentAuthScope, useAuthBase } from "@/stores/auth";
import useQueue from "@/stores/queue";
import useRadioNowPlaying, {
  withLiveRadioSong,
} from "@/stores/radioNowPlaying";
import useRecentPlays, { type RecentPlay } from "@/stores/recentPlays";
import { artworkUrl, queueTrackArtwork } from "@/utils/artwork";

type WidgetNative = {
  updateNowPlaying: (payload: {
    title: string | null;
    artist: string | null;
    coverUrl: string | null;
    isPlaying: boolean;
    bgColor: number;
  }) => void;
  setIsPlaying: (isPlaying: boolean) => void;
  // host -> headers, as JSON. The widget loads cover art with Glide from its
  // own process (often with no JS runtime alive at all), so it can't ask for
  // them on demand — they're persisted natively alongside the rest of its state.
  setImageHeaders: (json: string) => void;
  updateRecent: (
    items: {
      id: string;
      title: string;
      coverUrl: string | null;
      type: string;
      uri: string;
    }[],
  ) => void;
  takePendingControls?: () => Promise<string[]>;
};

const Native: WidgetNative | null =
  Platform.OS === "android" && NativeModules.WavioWidget
    ? (NativeModules.WavioWidget as WidgetNative)
    : null;

const DEFAULT_BG = 0xff000000 | 0;

const parseHexColor = (hex?: string): number => {
  if (!hex) return DEFAULT_BG;
  const clean = hex.replace("#", "");
  const value =
    clean.length === 6
      ? Number.parseInt(`ff${clean}`, 16)
      : clean.length === 8
        ? Number.parseInt(clean, 16)
        : Number.NaN;
  if (!Number.isFinite(value)) return DEFAULT_BG;
  return value | 0;
};

const bgColorCache = new Map<string, number>();
// A radio station pushes again at every song, under the same logo.
let failedBgCover: string | null = null;
async function resolveBgColor(coverUrl: string | null): Promise<number> {
  if (!coverUrl) return DEFAULT_BG;
  const cached = bgColorCache.get(coverUrl);
  if (cached != null) return cached;
  try {
    const result = await getColors(coverUrl, {
      fallback: "#000000",
      cache: true,
      key: coverUrl,
      headers: requestHeadersForUrl(coverUrl),
    });
    let hex: string | undefined;
    if (result.platform === "android") {
      hex = result.darkMuted ?? result.darkVibrant ?? result.dominant;
    } else if (result.platform === "ios") {
      hex = result.background ?? result.primary;
    }
    const color = parseHexColor(hex);
    bgColorCache.set(coverUrl, color);
    return color;
  } catch {
    failedBgCover = coverUrl;
    return DEFAULT_BG;
  }
}

// Glide in the widget carries the user's configured headers (mirrored natively by
// pushImageHeaders) but not credentials the app holds itself — a single-sign-on
// session's access token expires within minutes, and a share's password has no
// business in the widget's preferences. For those servers the widget gets the
// cover mirrored to a local file instead, like the media notification does.
function needsMirroredCover(url: string | null): url is string {
  return !!url && /^https?:/i.test(url) && !!authHeadersForUrl(url);
}

function widgetCover(url: string | null): string | null {
  if (!needsMirroredCover(url)) return url;
  return cachedArtworkUri(url) ?? null;
}

let lastTrackId: string | null = null;
let lastCoverUrl: string | null = null;
let lastNowPlayingToken = 0;

function currentCoverUrl(): string | null {
  const current = useQueue.getState().getCurrent();
  if (!current) return null;
  return (
    queueTrackArtwork(current) ||
    (typeof current.coverArt === "string" && current.coverArt
      ? artworkUrl(current.coverArt)
      : null) ||
    null
  );
}

async function pushNowPlaying() {
  if (!Native) return;
  const track = useQueue.getState().getCurrent();
  const current = track && withLiveRadioSong(track);
  const token = ++lastNowPlayingToken;
  if (!current) {
    Native.updateNowPlaying({
      title: null,
      artist: null,
      coverUrl: null,
      isPlaying: false,
      bgColor: DEFAULT_BG,
    });
    return;
  }
  const coverUrl = currentCoverUrl();
  lastCoverUrl = coverUrl;
  const isPlaying = getPlaybackSnapshot().playing;
  // Push the text/artwork straight away with whatever colour we can get for
  // free (a cached palette, else the default). Extracting the dominant colour
  // downloads and decodes the cover, which can take seconds on a cache miss —
  // never make the title/artist wait on it.
  const cachedBg = coverUrl ? bgColorCache.get(coverUrl) : undefined;
  let shownCover = widgetCover(coverUrl);
  Native.updateNowPlaying({
    title: current.title ?? null,
    artist: current.artist ?? null,
    coverUrl: shownCover,
    isPlaying,
    bgColor: cachedBg ?? DEFAULT_BG,
  });
  if (needsMirroredCover(coverUrl) && !shownCover) {
    shownCover = (await ensureArtworkCached(coverUrl)) ?? null;
    if (token !== lastNowPlayingToken || !shownCover) return;
    Native.updateNowPlaying({
      title: current.title ?? null,
      artist: current.artist ?? null,
      coverUrl: shownCover,
      isPlaying: getPlaybackSnapshot().playing,
      bgColor: cachedBg ?? DEFAULT_BG,
    });
  }
  if (cachedBg != null || (coverUrl && coverUrl === failedBgCover)) return;
  // Resolve the palette in the background and push once more when it lands, as
  // long as this is still the current track and the colour beats the default.
  const bgColor = await resolveBgColor(coverUrl);
  if (token !== lastNowPlayingToken || bgColor === DEFAULT_BG) return;
  Native.updateNowPlaying({
    title: current.title ?? null,
    artist: current.artist ?? null,
    coverUrl: shownCover,
    isPlaying: getPlaybackSnapshot().playing,
    bgColor,
  });
}

// Deep link mirroring HomeShortcut.tsx so a widget tap opens the same screen the
// in-app shortcut would. Radio stations carry their metadata as query params so
// the detail screen can render without a fetch.
function deepLinkFor(play: RecentPlay): string {
  switch (play.type) {
    case "artist":
      return `wavio://artists/${play.id}`;
    case "playlist":
      return `wavio://playlists/${play.id}`;
    case "favorites":
      return "wavio://favorites";
    case "internetRadioStation": {
      const params: [string, string | undefined][] = [
        ["streamUrl", play.streamUrl],
        ["name", play.title],
        ["homePageUrl", play.homePageUrl],
        ["imageUrl", play.coverArt],
        ["tags", play.tags],
        ["country", play.country],
        ["countrySubdivision", play.countrySubdivision],
        ["languages", play.languages],
        ["source", play.source],
      ];
      const query = params
        .filter((entry): entry is [string, string] => !!entry[1])
        .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
        .join("&");
      const base = `wavio://internet-radio-stations/${play.id}`;
      return query ? `${base}?${query}` : base;
    }
    default:
      return `wavio://albums/${play.id}`;
  }
}

let lastRecentToken = 0;

async function pushRecent() {
  if (!Native) return;
  const token = ++lastRecentToken;
  const plays = visibleRecentPlays(useRecentPlays.getState().recentPlays).slice(
    0,
    5,
  );
  const remoteCovers = plays.map((play) =>
    play.type === "internetRadioStation"
      ? (play.coverArt ?? null)
      : play.coverArt
        ? artworkUrl(play.coverArt)
        : null,
  );
  const send = (covers: (string | null)[]) =>
    Native.updateRecent(
      plays.map((play, index) => ({
        id: play.id,
        title: play.title,
        coverUrl: covers[index],
        type: play.type,
        uri: deepLinkFor(play),
      })),
    );
  const covers = remoteCovers.map(widgetCover);
  send(covers);
  const missing = remoteCovers.some(
    (url, index) => needsMirroredCover(url) && !covers[index],
  );
  if (!missing) return;
  const mirrored = await Promise.all(
    remoteCovers.map(async (url, index) =>
      needsMirroredCover(url) && !covers[index]
        ? ((await ensureArtworkCached(url)) ?? null)
        : covers[index],
    ),
  );
  if (token === lastRecentToken) send(mirrored);
}

let initialized = false;
let lastIsPlaying = false;

// Mirror the configured custom headers into the widget's native store so Glide
// can authenticate its cover-art requests. Tolerates an older native build that
// predates the method (JS can ship ahead of a rebuild).
function pushImageHeaders() {
  if (typeof Native?.setImageHeaders !== "function") return;
  Native.setImageHeaders(JSON.stringify(customHeaderHostMap()));
}

export function initWidget() {
  if (Platform.OS !== "android" || !Native || initialized) return;
  initialized = true;

  pushImageHeaders();
  subscribeCustomHeaders(pushImageHeaders);

  useQueue.subscribe((state) => {
    const current =
      state.currentIndex != null ? state.queue[state.currentIndex] : null;
    const id = current?.id ?? null;
    if (id === lastTrackId) return;
    lastTrackId = id;
    failedBgCover = null;
    void pushNowPlaying();
  });

  useRadioNowPlaying.subscribe(() => {
    void pushNowPlaying();
  });

  subscribeEffectiveOnline(() => {
    if (currentCoverUrl() !== lastCoverUrl) void pushNowPlaying();
  });

  subscribePlaybackState(() => {
    const playing = getPlaybackSnapshot().playing;
    if (playing === lastIsPlaying) return;
    lastIsPlaying = playing;
    Native.setIsPlaying(playing);
  });

  let lastScope = currentAuthScope();
  useAuthBase.subscribe(() => {
    // Keyed on the scope, not the URL, so a route swap (primary <-> fallback for
    // the same server) doesn't read as a new scope and wipe the widget.
    const scope = currentAuthScope();
    if (scope === lastScope) return;
    lastScope = scope;
    // New (server, user) scope: drop the previous one's now-playing and recent
    // strip rather than leaving them stale on the home screen. The recentPlays
    // rehydrate for the new scope pushes the fresh strip via the subscription
    // below; clear first so the old scope's items don't linger.
    lastTrackId = null;
    void pushNowPlaying();
    Native.updateRecent([]);
    void pushRecent();
  });

  useRecentPlays.subscribe(() => {
    void pushRecent();
  });
  subscribeEnabledFeatures(() => {
    void pushRecent();
  });

  void pushNowPlaying();
  void pushRecent();
}

function runControl(action: string) {
  switch (action) {
    case "play_pause":
      togglePlayPause();
      break;
    case "next":
      skipNext();
      break;
    case "prev":
      skipPrevious();
      break;
  }
}

let controlsStarted = false;

// Started from index.js: a tap with the app killed boots JS with no React tree.
export function startWidgetControls() {
  if (Platform.OS !== "android" || !Native || controlsStarted) return;
  controlsStarted = true;
  const ready = Promise.allSettled([
    hydratePlaybackStores(),
    configurePlayback(),
  ]);
  DeviceEventEmitter.addListener("WavioWidgetControl", (action: string) => {
    void ready.then(() => runControl(action));
  });
  if (typeof Native.takePendingControls !== "function") return;
  Native.takePendingControls()
    .then(async (pending) => {
      if (pending.length === 0) return;
      await ready;
      initWidget();
      for (const action of pending) runControl(action);
    })
    .catch((error) => {
      reportError(error, { area: "player", endpoint: "widget.takePending" });
    });
}
