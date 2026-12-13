// A lossy download gives way to the stream on unmetered Wi-Fi; a failed stream falls back once.
jest.mock("@/config/storage", () => {
  const mem = new Map<string, string>();
  const make = () => ({
    setItem: (k: string, v: string) => mem.set(k, v),
    getItem: (k: string) => mem.get(k) ?? null,
    removeItem: (k: string) => mem.delete(k),
  });
  return {
    storage: {
      set: (k: string, v: string) => mem.set(k, v),
      getString: (k: string) => mem.get(k) ?? null,
      remove: (k: string) => mem.delete(k),
    },
    zustandStorage: make(),
    createScopedStorage: () => make(),
    createDynamicScopedStorage: () => make(),
    createThrottledScopedJSONStorage: () =>
      jest.requireActual("zustand/middleware").createJSONStorage(() => make()),
    flushPendingScopedWrites: () => {},
    getAuthScope: () => "scope",
  };
});

const authState = {
  url: "https://server",
  username: "n",
  serverType: "opensubsonic",
};

const network = { unmetered: true, online: true };
const cachedUris: Record<string, string> = {};

jest.mock("@/stores/auth", () => ({
  useAuthBase: {
    getState: () => authState,
    subscribe: jest.fn(() => jest.fn()),
  },
  registerLogoutHandler: jest.fn(),
  currentAuthScope: () => "scope",
}));

jest.mock("@tanstack/react-query", () => ({
  onlineManager: { isOnline: () => true },
}));

jest.mock("@/config/queryClient", () => ({
  queryClient: { getQueryData: jest.fn(), setQueryData: jest.fn() },
}));

jest.mock("expo-audio", () => {
  const player = {
    play: jest.fn(),
    pause: jest.fn(),
    remove: jest.fn(),
    replace: jest.fn(),
    seekTo: jest.fn(),
    addListener: jest.fn(() => ({ remove: jest.fn() })),
    setPlaybackRate: jest.fn(),
    setActiveForLockScreen: jest.fn(),
    updateLockScreenMetadata: jest.fn(),
    setLockScreenStreamOffset: jest.fn(),
    setMediaButtons: jest.fn(),
    setQueueModes: jest.fn(),
    setLockScreenControls: jest.fn(),
    clearLockScreenControls: jest.fn(),
    currentTime: 0,
    duration: 0,
    playing: false,
    volume: 1,
  };
  return {
    createAudioPlayer: () => player,
    setAudioModeAsync: jest.fn(),
    __player: player,
  };
});

jest.mock("@/services/backend/streaming", () => ({
  streamUrl: (id: string, opts?: { forceTranscode?: boolean }) =>
    `https://server/stream/${id}${opts?.forceTranscode ? "?format=mp3" : ""}`,
  trackTranscodeInfo: () => ({ active: false, fromLabel: null, toLabel: null }),
}));
jest.mock("@/services/backend/mediaAnnotation", () => ({
  scrobble: jest.fn(async () => undefined),
}));
jest.mock("@/services/endlessRadio", () => ({
  fetchEndlessExtension: jest.fn(async () => []),
}));
jest.mock("@/services/network", () => ({
  getIsOnline: () => true,
  getServerReachable: () => true,
  getIsEffectivelyOnline: () => network.online,
  getIsUnmeteredNetwork: () => network.unmetered,
  probeServer: jest.fn(),
  subscribeRouteSwap: jest.fn(() => jest.fn()),
}));
jest.mock("@/services/trackCache", () => ({
  cachedTrackUri: (id: string) => cachedUris[id] ?? null,
  touchCachedTrack: jest.fn(),
  evictTracks: jest.fn(),
}));
jest.mock("@/services/errorReporting", () => ({
  reportError: jest.fn(),
  reportBreadcrumb: jest.fn(),
}));

jest.mock("@/config/i18n", () => ({
  __esModule: true,
  default: { t: (key: string) => key, language: "en" },
  applyZodLocale: jest.fn(),
}));

import { __resetDecodeFallbacks } from "@/services/playback/decodeFallback";
import { playTracks } from "@/services/player";
import { useAppBase } from "@/stores/app";
import useOffline, { type OfflineTrack } from "@/stores/offline";
import useQueue, { type QueueTrack } from "@/stores/queue";

const { __player: player } = jest.requireMock("expo-audio") as {
  __player: { replace: jest.Mock; addListener: jest.Mock };
};

const emitStatus = (error: string | null) => {
  const listener = player.addListener.mock.calls.find(
    ([event]: [string]) => event === "playbackStatusUpdate",
  )?.[1] as (status: Record<string, unknown>) => void;
  listener({
    error,
    playbackState: "idle",
    duration: 0,
    currentTime: 0,
    playing: false,
  });
};

const track = (id: string): QueueTrack =>
  ({
    id,
    url: `https://server/stream/${id}`,
    title: id,
    suffix: "flac",
  }) as QueueTrack;

const lossyDownload = (id: string): OfflineTrack =>
  ({
    id,
    title: id,
    duration: 200,
    path: `/data/${id}.opus`,
    size: (128 * 1000 * 200) / 8,
    downloadedAt: "2026-12-01T00:00:00Z",
    fileSuffix: "opus",
    sourceSuffix: "flac",
    sourceBitRate: 900,
  }) as OfflineTrack;

const lastUri = () => player.replace.mock.calls.at(-1)?.[0].uri as string;
const loadCount = () => player.replace.mock.calls.length;

beforeEach(() => {
  authState.serverType = "opensubsonic";
  network.unmetered = true;
  network.online = true;
  for (const key of Object.keys(cachedUris)) delete cachedUris[key];
  __resetDecodeFallbacks();
  useAppBase.setState({
    streamOverLossyDownloads: true,
    streamingFormat: "raw",
    maxBitRate: null,
  });
  player.replace.mockClear();
  useOffline.setState({ downloadedTracks: {} } as never);
  useQueue.setState({
    queue: [],
    currentIndex: null,
    removePlayed: true,
    repeatMode: "off",
    shuffle: false,
    originalOrderIds: null,
    source: null,
  });
  emitStatus(null);
});

const download = (id: string) =>
  useOffline.setState({
    downloadedTracks: { [id]: lossyDownload(id) },
  } as never);

describe("stream instead of a lossy download", () => {
  it("streams a lossy download on unmetered Wi-Fi", () => {
    download("a1");
    playTracks([track("a1")]);
    expect(lastUri()).toBe("https://server/stream/a1");
  });

  it("plays the download with the setting off", () => {
    download("a2");
    useAppBase.setState({ streamOverLossyDownloads: false });
    playTracks([track("a2")]);
    expect(lastUri()).toBe("/data/a2.opus");
  });

  it.each([
    ["metered Wi-Fi or cellular", { unmetered: false, online: true }],
    ["offline", { unmetered: false, online: false }],
  ])("plays the download on %s", (_name, state) => {
    Object.assign(network, state);
    download("a3");
    playTracks([track("a3")]);
    expect(lastUri()).toBe("/data/a3.opus");
  });

  it("plays the download when the Wi-Fi cap leaves it equal or better", () => {
    download("a4");
    useAppBase.setState({ maxBitRate: 96 });
    playTracks([track("a4")]);
    expect(lastUri()).toBe("/data/a4.opus");
  });

  it("ignores a prefetched copy that could undercut the stream", () => {
    download("a5");
    cachedUris.a5 = "/cache/a5.mp3";
    playTracks([track("a5")]);
    expect(lastUri()).toBe("https://server/stream/a5");
  });

  it("still plays a prefetched copy of a track with no download", () => {
    cachedUris.a6 = "/cache/a6.mp3";
    playTracks([track("a6")]);
    expect(lastUri()).toBe("/cache/a6.mp3");
  });

  it("falls back to the download when the stream fails, once", () => {
    download("f1");
    playTracks([track("f1")]);
    expect(lastUri()).toBe("https://server/stream/f1");
    const before = loadCount();
    emitStatus("Source error");
    expect(loadCount()).toBe(before + 1);
    expect(lastUri()).toBe("/data/f1.opus");
    // The download then failing is an ordinary failure: no bounce back to the
    // stream, no further reload through the stream-over-download rule.
    emitStatus("Unexpected runtime error");
    expect(lastUri()).not.toBe("https://server/stream/f1");
  });

  it("does not reload for a failure of the download itself", () => {
    download("f2");
    useAppBase.setState({ streamOverLossyDownloads: false });
    playTracks([track("f2")]);
    const before = loadCount();
    emitStatus("Playback was interrupted");
    expect(loadCount()).toBe(before);
  });
});
