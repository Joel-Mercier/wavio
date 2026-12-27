// A lossy copy of a lossless track gives way to the stream on unmetered Wi-Fi, and back.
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

const network = { unmetered: true, online: true, cellular: false };
const mockConnectionTypeListeners = new Set<() => void>();
const cachedUris: Record<string, string> = {};
const transcode = { active: false };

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
  trackTranscodeInfo: () => ({
    active: transcode.active,
    fromLabel: null,
    toLabel: null,
  }),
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
  getEffectiveMaxBitRate: (wifi: number | null, cellular: number | null) =>
    network.cellular ? (cellular ?? wifi) : wifi,
  getEffectiveStreamingFormat: (wifi: string, cellular: string) =>
    network.cellular && cellular !== "same" ? cellular : wifi,
  probeServer: jest.fn(),
  subscribeRouteSwap: jest.fn(() => jest.fn()),
  subscribeUnmeteredNetwork: jest.fn(() => jest.fn()),
  subscribeConnectionType: (cb: () => void) => {
    mockConnectionTypeListeners.add(cb);
    return () => mockConnectionTypeListeners.delete(cb);
  },
  subscribeEffectiveOnline: jest.fn(() => jest.fn()),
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

import { subscribeRouteSwap } from "@/services/network";
import { __resetDecodeFallbacks } from "@/services/playback/decodeFallback";
import useLoadedSource from "@/services/playback/loadedSource";
import {
  playTracks,
  reevaluateLoadedSource,
  startLoadedSourceWatch,
} from "@/services/player";
import { useAppBase } from "@/stores/app";
import useOffline, { type OfflineTrack } from "@/stores/offline";
import useQueue, { type QueueTrack } from "@/stores/queue";

const { __player: player } = jest.requireMock("expo-audio") as {
  __player: {
    replace: jest.Mock;
    addListener: jest.Mock;
    play: jest.Mock;
    seekTo: jest.Mock;
    currentTime: number;
    playing: boolean;
  };
};

const emitStatus = (
  error: string | null,
  over: Record<string, unknown> = {},
) => {
  const listener = player.addListener.mock.calls.find(
    ([event]: [string]) => event === "playbackStatusUpdate",
  )?.[1] as (status: Record<string, unknown>) => void;
  listener({
    error,
    playbackState: "idle",
    duration: 0,
    currentTime: 0,
    playing: false,
    ...over,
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
  network.cellular = false;
  transcode.active = false;
  for (const key of Object.keys(cachedUris)) delete cachedUris[key];
  __resetDecodeFallbacks();
  useAppBase.setState({
    streamOverLossyDownloads: true,
    streamOverLossyDownloadsOnMobileData: false,
    streamingFormat: "raw",
    maxBitRate: null,
    cellularStreamingFormat: "same",
    cellularMaxBitRate: null,
  });
  player.replace.mockClear();
  player.play.mockClear();
  player.seekTo.mockClear();
  player.currentTime = 0;
  player.playing = false;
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

// First on purpose: rehydrating the queue ends pre-launch mode for later tests.
describe("restored track while NetInfo still says unknown", () => {
  it("is loaded again from the stream once the link resolves as unmetered", () => {
    network.unmetered = false;
    download("r1");
    const { createDynamicScopedStorage } = jest.requireMock(
      "@/config/storage",
    ) as { createDynamicScopedStorage: () => Storage };
    const storage = createDynamicScopedStorage();
    storage.setItem("queueStore:queue", JSON.stringify([track("r1")]));
    storage.setItem(
      "queueStore:cursor",
      JSON.stringify({
        currentIndex: 0,
        repeatMode: "off",
        shuffle: false,
        source: null,
      }),
    );
    useQueue.persist.rehydrate();
    expect(lastUri()).toBe("/data/r1.opus");

    // Nothing changed yet: still unknown, the download stays.
    const before = loadCount();
    reevaluateLoadedSource();
    expect(loadCount()).toBe(before);

    network.unmetered = true;
    reevaluateLoadedSource();
    expect(lastUri()).toBe("https://server/stream/r1");
    expect(useLoadedSource.getState().loaded?.kind).toBe("stream");
    expect(player.play).not.toHaveBeenCalled();
  });

  it("leaves a track that already started on its source", () => {
    network.unmetered = false;
    download("r2");
    playTracks([track("r2")]);
    expect(lastUri()).toBe("/data/r2.opus");
    const before = loadCount();
    network.unmetered = true;
    reevaluateLoadedSource();
    expect(loadCount()).toBe(before);
  });
});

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

  it("streams on mobile data when allowed", () => {
    Object.assign(network, { unmetered: false, cellular: true });
    useAppBase.setState({ streamOverLossyDownloadsOnMobileData: true });
    download("a7");
    playTracks([track("a7")]);
    expect(lastUri()).toBe("https://server/stream/a7");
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

  it.each([
    ["a bitrate cap", { maxBitRate: 320 }],
    ["a lossy streaming format", { streamingFormat: "opus" as const }],
  ])("plays the download when the Wi-Fi settings set %s", (_name, settings) => {
    download("a4");
    useAppBase.setState(settings);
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

  it("falls back to the download where the stream stopped, and keeps playing", () => {
    download("f3");
    playTracks([track("f3")]);
    emitStatus(null, { playbackState: "ready", playing: true });
    player.currentTime = 42;
    emitStatus("Source error");
    expect(lastUri()).toBe("/data/f3.opus");
    expect(player.seekTo).toHaveBeenLastCalledWith(42);
    expect(player.play).toHaveBeenCalled();
  });

  it("falls back to the download when Wi-Fi was lost before the stream failed", () => {
    download("f4");
    playTracks([track("f4")]);
    player.currentTime = 42;
    network.unmetered = false;
    emitStatus("Source error");
    expect(lastUri()).toBe("/data/f4.opus");
    expect(player.seekTo).toHaveBeenLastCalledWith(42);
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

describe("network changes while a track is loaded", () => {
  it.each([
    ["Wi-Fi is lost or metered", { unmetered: false }],
    ["the server stops answering", { online: false }],
  ])("moves a stream to the download when %s", (_name, change) => {
    download("n1");
    playTracks([track("n1")]);
    expect(lastUri()).toBe("https://server/stream/n1");
    player.playing = true;
    player.currentTime = 42;
    Object.assign(network, change);
    reevaluateLoadedSource();
    expect(lastUri()).toBe("/data/n1.opus");
    expect(player.seekTo).toHaveBeenLastCalledWith(42);
    expect(player.play).toHaveBeenCalled();
    expect(useLoadedSource.getState().loaded?.overDownload).toBe(false);
  });

  it("leaves the stream alone while the rule still picks it", () => {
    download("n2");
    playTracks([track("n2")]);
    const before = loadCount();
    reevaluateLoadedSource();
    expect(loadCount()).toBe(before);
  });

  it("keeps a playing download on it when Wi-Fi comes back", () => {
    network.unmetered = false;
    download("n3");
    playTracks([track("n3")]);
    player.playing = true;
    const before = loadCount();
    network.unmetered = true;
    reevaluateLoadedSource();
    expect(loadCount()).toBe(before);
  });

  it("leaves a plain stream alone", () => {
    playTracks([track("n4")]);
    const before = loadCount();
    network.unmetered = false;
    reevaluateLoadedSource();
    expect(loadCount()).toBe(before);
  });

  it("streams the next play once back on Wi-Fi", () => {
    download("n5");
    playTracks([track("n5")]);
    network.unmetered = false;
    reevaluateLoadedSource();
    expect(lastUri()).toBe("/data/n5.opus");
    network.unmetered = true;
    playTracks([track("n5")]);
    expect(lastUri()).toBe("https://server/stream/n5");
  });
});

describe("a download that started before Wi-Fi joined", () => {
  const startOffWifi = (id: string) => {
    network.unmetered = false;
    download(id);
    playTracks([track(id)]);
    expect(lastUri()).toBe(`/data/${id}.opus`);
    network.unmetered = true;
  };

  it("still recovers from a decode failure through a server transcode", () => {
    startOffWifi("d1");
    emitStatus("Source error");
    expect(lastUri()).toBe("https://server/stream/d1?format=mp3");
  });

  it("is not moved onto the stream by a route swap", () => {
    startOffWifi("d2");
    const onSwap = (subscribeRouteSwap as jest.Mock).mock
      .calls[0][0] as (swap: { fromFailed: boolean }) => void;
    const before = loadCount();
    onSwap({ fromFailed: true });
    expect(loadCount()).toBe(before);
  });
});

describe("settings changes while a track is loaded", () => {
  let stop: () => void;
  beforeAll(() => {
    stop = startLoadedSourceWatch();
  });
  afterAll(() => stop());

  it.each([
    ["the setting is turned off", { streamOverLossyDownloads: false }],
    ["Wi-Fi streams get a bitrate cap", { maxBitRate: 320 }],
    ["Wi-Fi streams get a lossy format", { streamingFormat: "opus" as const }],
  ])("moves a stream to the download when %s", (_name, settings) => {
    download("s1");
    playTracks([track("s1")]);
    expect(lastUri()).toBe("https://server/stream/s1");
    player.currentTime = 42;
    useAppBase.setState(settings);
    expect(lastUri()).toBe("/data/s1.opus");
    expect(player.seekTo).toHaveBeenLastCalledWith(42);
  });

  it.each([
    [
      "mobile data streaming is turned off",
      { streamOverLossyDownloadsOnMobileData: false },
    ],
    ["mobile data gets a bitrate cap", { cellularMaxBitRate: 320 }],
    [
      "mobile data gets a lossy format",
      { cellularStreamingFormat: "opus" as const },
    ],
  ])(
    "moves a stream on mobile data to the download when %s",
    (_name, settings) => {
      Object.assign(network, { unmetered: false, cellular: true });
      useAppBase.setState({ streamOverLossyDownloadsOnMobileData: true });
      download("s3");
      playTracks([track("s3")]);
      expect(lastUri()).toBe("https://server/stream/s3");
      player.currentTime = 42;
      useAppBase.setState(settings);
      expect(lastUri()).toBe("/data/s3.opus");
      expect(player.seekTo).toHaveBeenLastCalledWith(42);
    },
  );

  it("moves a stream to the download when metered Wi-Fi gives way to cellular", () => {
    Object.assign(network, { unmetered: false, cellular: false });
    useAppBase.setState({
      streamOverLossyDownloadsOnMobileData: true,
      cellularStreamingFormat: "opus",
    });
    download("s4");
    playTracks([track("s4")]);
    expect(lastUri()).toBe("https://server/stream/s4");
    player.playing = true;
    player.currentTime = 42;
    network.cellular = true;
    for (const cb of mockConnectionTypeListeners) cb();
    expect(lastUri()).toBe("/data/s4.opus");
    expect(player.seekTo).toHaveBeenLastCalledWith(42);
  });

  it("ignores unrelated settings", () => {
    download("s2");
    playTracks([track("s2")]);
    const before = loadCount();
    useAppBase.setState({ downloadsWifiOnly: true });
    expect(loadCount()).toBe(before);
  });
});

describe("loaded source the quality line reads", () => {
  const loaded = () => useLoadedSource.getState().loaded;

  it("streamed raw", () => {
    download("l1");
    playTracks([track("l1")]);
    expect(loaded()).toEqual({
      trackId: "l1",
      kind: "stream",
      transcoded: false,
      overDownload: true,
    });
  });

  it("streamed with a server transcode", () => {
    transcode.active = true;
    playTracks([track("l2")]);
    expect(loaded()).toEqual({
      trackId: "l2",
      kind: "stream",
      transcoded: true,
      overDownload: false,
    });
  });

  it("the download", () => {
    network.unmetered = false;
    download("l3");
    playTracks([track("l3")]);
    expect(loaded()).toEqual({
      trackId: "l3",
      kind: "disk",
      transcoded: false,
      overDownload: false,
    });
  });

  it("the download after the stream failed", () => {
    download("l4");
    playTracks([track("l4")]);
    expect(loaded()?.kind).toBe("stream");
    emitStatus("Source error");
    expect(loaded()).toEqual({
      trackId: "l4",
      kind: "disk",
      transcoded: false,
      overDownload: false,
    });
  });
});
