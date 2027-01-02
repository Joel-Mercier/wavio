// services/player.ts endless playback: a tail is only "tried" when its
// extension came back empty, not when what it appended was removed since.
jest.mock("@/config/storage", () => {
  const mem = new Map<string, string>();
  const make = () => ({
    setItem: (k: string, v: string) => mem.set(k, v),
    getItem: (k: string) => mem.get(k) ?? null,
    removeItem: (k: string) => mem.delete(k),
  });
  const noBackup = new Map<string, string>();
  return {
    storage: {
      set: (k: string, v: string) => mem.set(k, v),
      getString: (k: string) => mem.get(k) ?? null,
      remove: (k: string) => mem.delete(k),
    },
    getNoBackupStorage: () => ({
      set: (k: string, v: string) => noBackup.set(k, v),
      getString: (k: string) => noBackup.get(k),
      remove: (k: string) => noBackup.delete(k),
    }),
    zustandStorage: make(),
    createScopedStorage: () => make(),
    createDynamicScopedStorage: () => make(),
    createThrottledScopedJSONStorage: () =>
      jest.requireActual("zustand/middleware").createJSONStorage(() => make()),
    flushPendingScopedWrites: () => {},
    getAuthScope: () => "scope",
  };
});

jest.mock("@/stores/auth", () => ({
  useAuthBase: {
    getState: () => ({
      url: "https://server",
      username: "n",
      serverId: "s1",
      serverType: "opensubsonic",
    }),
    subscribe: jest.fn(() => jest.fn()),
  },
  registerLogoutHandler: jest.fn(),
  currentAuthScope: () => "scope",
}));

jest.mock("@tanstack/react-query", () => ({
  onlineManager: { isOnline: () => true },
}));

jest.mock("@/config/queryClient", () => ({
  queryClient: {
    getQueryData: jest.fn(),
    setQueryData: jest.fn(),
    setQueriesData: jest.fn(),
    invalidateQueries: jest.fn(),
  },
}));

jest.mock("expo-audio", () => {
  const listeners = new Map();
  const player = {
    play: jest.fn(),
    pause: jest.fn(),
    remove: jest.fn(),
    replace: jest.fn(),
    seekTo: jest.fn(),
    addListener: jest.fn((event, cb) => {
      listeners.set(event, cb);
      return { remove: jest.fn() };
    }),
    setPlaybackRate: jest.fn(),
    setActiveForLockScreen: jest.fn(),
    updateLockScreenMetadata: jest.fn(),
    setLockScreenStreamOffset: jest.fn(),
    setMediaButtons: jest.fn(),
    setLockScreenControls: jest.fn(),
    clearLockScreenControls: jest.fn(),
    currentTime: 0,
    duration: 0,
    playing: false,
    volume: 1,
  };
  // biome-ignore lint/suspicious/noExplicitAny: test-only handle on the engine
  (globalThis as any).__audioPlayer = player;
  // biome-ignore lint/suspicious/noExplicitAny: test-only handle on the engine
  (globalThis as any).__audioListeners = listeners;
  return { createAudioPlayer: () => player, setAudioModeAsync: jest.fn() };
});

jest.mock("@/services/backend/streaming", () => ({
  streamUrl: (id: string) => `https://server/stream/${id}`,
  trackTranscodeInfo: () => ({ active: false, fromLabel: null, toLabel: null }),
}));
jest.mock("@/services/backend/mediaAnnotation", () => ({
  scrobble: jest.fn(async () => undefined),
}));
const mockFetchEndlessExtension = jest.fn();
jest.mock("@/services/endlessRadio", () => ({
  fetchEndlessExtension: (...args: unknown[]) =>
    mockFetchEndlessExtension(...args),
}));
const mockMaybeMixBetween = jest.fn();
jest.mock("@/services/queueStyle/mixBetween", () => ({
  maybeMixBetween: (...args: unknown[]) => mockMaybeMixBetween(...args),
}));
let mockConnectionType = "wifi";
jest.mock("@/services/network", () => ({
  getConnectionType: () => mockConnectionType,
  getIsOnline: () => true,
  getServerReachable: () => true,
  getIsEffectivelyOnline: () => true,
  probeServer: jest.fn(),
  subscribeRouteSwap: jest.fn(() => jest.fn()),
}));
jest.mock("@/config/i18n", () => ({
  __esModule: true,
  default: { t: (key: string) => key, language: "en" },
  applyZodLocale: jest.fn(),
}));

import {
  advanceAfterTrackEnd,
  consumeAutomaticAdvance,
} from "@/services/playback/remoteAdvance";
import {
  type RemoteTarget,
  registerRemoteTarget,
} from "@/services/playback/remoteTarget";
import {
  play,
  playTracks,
  startTrackRadio,
  togglePlayPause,
} from "@/services/player";
import { useAppBase } from "@/stores/app";
import useQueue, { type QueueTrack } from "@/stores/queue";

// biome-ignore lint/suspicious/noExplicitAny: test-only handle on the engine
const player = (globalThis as any).__audioPlayer;
const emitStatus = (status: Record<string, unknown>) =>
  // biome-ignore lint/suspicious/noExplicitAny: test-only handle on the engine
  (globalThis as any).__audioListeners.get("playbackStatusUpdate")({
    playing: false,
    currentTime: 0,
    duration: 0,
    didJustFinish: false,
    ...status,
  });

const song = (id: string, extra: Partial<QueueTrack> = {}): QueueTrack =>
  ({
    id,
    url: `https://server/stream/${id}`,
    title: id,
    duration: 240,
    ...extra,
  }) as QueueTrack;

const remote = {
  active: false,
  playing: false,
  currentTime: 0,
  duration: 0,
  listeners: new Set<() => void>(),
};

registerRemoteTarget({
  id: "fake",
  isActive: () => remote.active,
  play: jest.fn(),
  pause: jest.fn(),
  togglePlayPause: jest.fn(),
  seekTo: jest.fn(),
  skipNext: jest.fn(),
  skipPrevious: jest.fn(),
  getCurrentTime: () => remote.currentTime,
  isPlaying: () => remote.playing,
  release: jest.fn(async () => {}),
  isInterpolating: () => false,
  readSnapshot: () => ({
    playing: remote.playing,
    buffering: false,
    currentTime: remote.currentTime,
    duration: remote.duration,
  }),
  subscribe: (onChange) => {
    remote.listeners.add(onChange);
    return () => remote.listeners.delete(onChange);
  },
} as RemoteTarget);

const remoteUpdate = (state: Partial<typeof remote>) => {
  Object.assign(remote, state);
  for (const listener of remote.listeners) listener();
};

const flush = () => new Promise((resolve) => setImmediate(resolve));
const ids = () => useQueue.getState().queue.map((track) => track.id);

beforeAll(() => {
  useQueue.persist.rehydrate();
});

beforeEach(() => {
  jest.clearAllMocks();
  mockFetchEndlessExtension.mockReset();
  Object.assign(remote, {
    active: false,
    playing: false,
    currentTime: 0,
    duration: 0,
  });
  useAppBase.setState({
    endlessPlaybackEnabled: true,
    trackCacheEnabled: false,
    trackCacheCount: 5,
  });
  useQueue.setState({
    queue: [],
    currentIndex: null,
    removePlayed: false,
    repeatMode: "off",
    shuffle: false,
    originalOrderIds: null,
    source: null,
  });
});

describe("queue style between songs", () => {
  test("follows this device's playback, not a paused one", () => {
    playTracks([song("a"), song("b")], 0);
    emitStatus({ playing: false, currentTime: 12, duration: 240 });
    expect(mockMaybeMixBetween).not.toHaveBeenCalled();
    emitStatus({ playing: true, currentTime: 12, duration: 240 });
    expect(mockMaybeMixBetween).toHaveBeenCalledWith(12);
  });

  test("follows the receiver while casting, not the parked engine", () => {
    playTracks([song("a"), song("b")], 0);
    remoteUpdate({ active: true, playing: true, currentTime: 30 });
    expect(mockMaybeMixBetween).toHaveBeenLastCalledWith(30);
    mockMaybeMixBetween.mockClear();
    emitStatus({ playing: true, currentTime: 99, duration: 240 });
    expect(mockMaybeMixBetween).not.toHaveBeenCalled();
  });
});

describe("endless playback at the queue tail", () => {
  test("extends again when the tracks it appended were removed", async () => {
    mockFetchEndlessExtension.mockResolvedValueOnce([
      song("e1", { autoQueued: true }),
      song("e2", { autoQueued: true }),
    ]);
    playTracks([song("x")], 0);
    emitStatus({ playing: true, currentTime: 225, duration: 240 });
    await flush();
    expect(ids()).toEqual(["x", "e1", "e2"]);

    useQueue.getState().removeAtIndices([1, 2]);
    mockFetchEndlessExtension.mockResolvedValueOnce([
      song("e3", { autoQueued: true }),
    ]);
    emitStatus({
      playing: false,
      currentTime: 240,
      duration: 240,
      didJustFinish: true,
    });
    await flush();

    expect(mockFetchEndlessExtension).toHaveBeenCalledTimes(2);
    expect(useQueue.getState().getCurrent()?.id).toBe("e3");
  });

  test("stops at the end when the extension for this tail came back empty", async () => {
    mockFetchEndlessExtension.mockResolvedValue([]);
    playTracks([song("y")], 0);
    emitStatus({ playing: true, currentTime: 225, duration: 240 });
    await flush();
    emitStatus({
      playing: false,
      currentTime: 240,
      duration: 240,
      didJustFinish: true,
    });
    await flush();

    expect(mockFetchEndlessExtension).toHaveBeenCalledTimes(1);
    expect(player.pause).toHaveBeenCalled();
    expect(useQueue.getState().getCurrent()?.id).toBe("y");
  });

  test("tries a seed that came back empty again in a new queue", async () => {
    mockFetchEndlessExtension.mockResolvedValueOnce([]);
    playTracks([song("g")], 0);
    emitStatus({ playing: true, currentTime: 225, duration: 240 });
    await flush();
    emitStatus({ playing: true, currentTime: 230, duration: 240 });
    await flush();
    expect(mockFetchEndlessExtension).toHaveBeenCalledTimes(1);

    mockFetchEndlessExtension.mockResolvedValueOnce([
      song("g1", { autoQueued: true }),
    ]);
    playTracks([song("g")], 0);
    emitStatus({ playing: true, currentTime: 225, duration: 240 });
    await flush();

    expect(mockFetchEndlessExtension).toHaveBeenCalledTimes(2);
    expect(ids()).toEqual(["g", "g1"]);
  });

  test("pauses, not just rewinds, when the tail ends before an empty extension lands", async () => {
    let resolveFetch: (tracks: QueueTrack[]) => void = () => {};
    mockFetchEndlessExtension.mockReturnValueOnce(
      new Promise<QueueTrack[]>((resolve) => {
        resolveFetch = resolve;
      }),
    );
    playTracks([song("z")], 0);
    emitStatus({ playing: true, currentTime: 225, duration: 240 });
    emitStatus({
      playing: false,
      currentTime: 240,
      duration: 240,
      didJustFinish: true,
    });
    player.pause.mockClear();

    resolveFetch([]);
    await flush();

    expect(player.pause).toHaveBeenCalled();
    expect(useQueue.getState().getCurrent()?.id).toBe("z");
  });
});

describe("Play while the extension loads on this device", () => {
  test.each([
    ["the play/pause button", () => togglePlayPause()],
    ["Play", () => play()],
  ])(
    "%s restarts the finished track instead of doing nothing",
    async (_, press) => {
      let resolveFetch: (tracks: QueueTrack[]) => void = () => {};
      mockFetchEndlessExtension.mockReturnValueOnce(
        new Promise<QueueTrack[]>((resolve) => {
          resolveFetch = resolve;
        }),
      );
      playTracks([song("lp")], 0);
      emitStatus({
        playing: false,
        currentTime: 240,
        duration: 240,
        didJustFinish: true,
      });
      player.seekTo.mockClear();
      player.play.mockClear();

      press();
      expect(player.seekTo).toHaveBeenCalledWith(0);
      expect(player.play).toHaveBeenCalled();

      resolveFetch([song("lp1", { autoQueued: true })]);
      await flush();

      expect(ids()).toEqual(["lp", "lp1"]);
      expect(useQueue.getState().getCurrent()?.id).toBe("lp");
    },
  );

  test("loads the finished track again when the engine was stopped meanwhile", async () => {
    let resolveFetch: (tracks: QueueTrack[]) => void = () => {};
    mockFetchEndlessExtension.mockReturnValueOnce(
      new Promise<QueueTrack[]>((resolve) => {
        resolveFetch = resolve;
      }),
    );
    playTracks([song("stopped")], 0);
    emitStatus({
      playing: false,
      currentTime: 240,
      duration: 240,
      didJustFinish: true,
    });
    player.currentTime = 240;
    player.currentStatus = { playbackState: "idle" };
    player.replace.mockClear();
    player.seekTo.mockClear();
    player.play.mockClear();
    try {
      togglePlayPause();
      expect(player.replace).toHaveBeenCalledTimes(1);
      expect(player.seekTo).toHaveBeenCalledWith(0);
      expect(player.play).toHaveBeenCalled();
    } finally {
      player.currentTime = 0;
      player.currentStatus = undefined;
      resolveFetch([]);
      await flush();
    }
  });
});

describe("endless playback on a remote output (issue #347)", () => {
  const handlers = () => ({ reload: jest.fn(), stop: jest.fn() });

  test("carries on from a tail the receiver finished before any prefetch", async () => {
    remote.active = true;
    mockFetchEndlessExtension.mockResolvedValueOnce([
      song("r1", { autoQueued: true }),
    ]);
    playTracks([song("q")], 0);
    consumeAutomaticAdvance();
    const { reload, stop } = handlers();

    advanceAfterTrackEnd({ reload, stop });
    expect(mockFetchEndlessExtension).toHaveBeenCalledTimes(1);
    expect(stop).toHaveBeenCalledTimes(1);
    await flush();

    expect(stop).toHaveBeenCalledTimes(1);
    expect(useQueue.getState().getCurrent()?.id).toBe("r1");
    expect(consumeAutomaticAdvance()).toBe(true);
  });

  test("keeps the receiver parked when the extension comes back empty", async () => {
    remote.active = true;
    mockFetchEndlessExtension.mockResolvedValueOnce([]);
    playTracks([song("w")], 0);
    const { reload, stop } = handlers();

    advanceAfterTrackEnd({ reload, stop });
    await flush();

    expect(stop).toHaveBeenCalledTimes(1);
    expect(reload).not.toHaveBeenCalled();
    expect(useQueue.getState().getCurrent()?.id).toBe("w");
  });

  test("keeps the finished track when nothing fetched could be queued", async () => {
    remote.active = true;
    let resolveFetch: (tracks: QueueTrack[]) => void = () => {};
    mockFetchEndlessExtension.mockReturnValueOnce(
      new Promise<QueueTrack[]>((resolve) => {
        resolveFetch = resolve;
      }),
    );
    playTracks([song("h")], 0);
    advanceAfterTrackEnd(handlers());
    const enqueueEnd = useQueue.getState().enqueueEnd;
    useQueue.setState({ enqueueEnd: () => 0 });

    resolveFetch([song("h1", { autoQueued: true })]);
    await flush();
    useQueue.setState({ enqueueEnd });

    expect(useQueue.getState().currentIndex).toBe(0);
    expect(useQueue.getState().getCurrent()?.id).toBe("h");
  });

  test("leaves a track the listener picked during the fetch alone", async () => {
    remote.active = true;
    let resolveFetch: (tracks: QueueTrack[]) => void = () => {};
    mockFetchEndlessExtension.mockReturnValueOnce(
      new Promise<QueueTrack[]>((resolve) => {
        resolveFetch = resolve;
      }),
    );
    playTracks([song("k0"), song("k")], 1);
    advanceAfterTrackEnd(handlers());
    useQueue.getState().setCurrentIndex(0);

    resolveFetch([song("k1", { autoQueued: true })]);
    await flush();

    expect(ids()).toEqual(["k0", "k", "k1"]);
    expect(useQueue.getState().getCurrent()?.id).toBe("k0");
  });

  test("leaves the finished track alone once Play restarted it", async () => {
    remote.active = true;
    let resolveFetch: (tracks: QueueTrack[]) => void = () => {};
    mockFetchEndlessExtension.mockReturnValueOnce(
      new Promise<QueueTrack[]>((resolve) => {
        resolveFetch = resolve;
      }),
    );
    playTracks([song("m")], 0);
    advanceAfterTrackEnd(handlers());
    play();

    resolveFetch([song("m1", { autoQueued: true })]);
    await flush();

    expect(ids()).toEqual(["m", "m1"]);
    expect(useQueue.getState().getCurrent()?.id).toBe("m");
  });

  test("leaves the finished track alone once the play/pause button restarted it", async () => {
    remote.active = true;
    let resolveFetch: (tracks: QueueTrack[]) => void = () => {};
    mockFetchEndlessExtension.mockReturnValueOnce(
      new Promise<QueueTrack[]>((resolve) => {
        resolveFetch = resolve;
      }),
    );
    playTracks([song("o")], 0);
    advanceAfterTrackEnd(handlers());
    togglePlayPause();

    resolveFetch([song("o1", { autoQueued: true })]);
    await flush();

    expect(ids()).toEqual(["o", "o1"]);
    expect(useQueue.getState().getCurrent()?.id).toBe("o");
  });

  test("drops the continuation when playback moved to another output", async () => {
    remote.active = true;
    let resolveFetch: (tracks: QueueTrack[]) => void = () => {};
    mockFetchEndlessExtension.mockReturnValueOnce(
      new Promise<QueueTrack[]>((resolve) => {
        resolveFetch = resolve;
      }),
    );
    playTracks([song("n")], 0);
    const { reload, stop } = handlers();
    advanceAfterTrackEnd({ reload, stop });
    remote.active = false;

    resolveFetch([song("n1", { autoQueued: true })]);
    await flush();

    expect(useQueue.getState().getCurrent()?.id).toBe("n");
    expect(reload).not.toHaveBeenCalled();
  });

  test("prefetches from the receiver's progress so the advance is seamless", async () => {
    remote.active = true;
    mockFetchEndlessExtension.mockResolvedValueOnce([
      song("p1", { autoQueued: true }),
    ]);
    playTracks([song("v")], 0);
    remoteUpdate({ playing: true, currentTime: 100, duration: 240 });
    expect(mockFetchEndlessExtension).not.toHaveBeenCalled();
    remoteUpdate({ currentTime: 225 });
    await flush();
    expect(ids()).toEqual(["v", "p1"]);

    const { reload, stop } = handlers();
    advanceAfterTrackEnd({ reload, stop });

    expect(stop).not.toHaveBeenCalled();
    expect(mockFetchEndlessExtension).toHaveBeenCalledTimes(1);
    expect(useQueue.getState().getCurrent()?.id).toBe("p1");
  });

  test("stops at once when the prefetch for this tail came back empty", async () => {
    remote.active = true;
    mockFetchEndlessExtension.mockResolvedValueOnce([]);
    playTracks([song("u")], 0);
    remoteUpdate({ playing: true, currentTime: 225, duration: 240 });
    await flush();

    const { reload, stop } = handlers();
    advanceAfterTrackEnd({ reload, stop });

    expect(stop).toHaveBeenCalledTimes(1);
    expect(mockFetchEndlessExtension).toHaveBeenCalledTimes(1);
  });

  test("stops at once with endless playback off", () => {
    useAppBase.setState({ endlessPlaybackEnabled: false });
    remote.active = true;
    playTracks([song("t")], 0);
    const { reload, stop } = handlers();

    advanceAfterTrackEnd({ reload, stop });

    expect(stop).toHaveBeenCalledTimes(1);
    expect(mockFetchEndlessExtension).not.toHaveBeenCalled();
  });

  test("extends the tail before removing it when played tracks are removed", async () => {
    remote.active = true;
    useQueue.setState({ removePlayed: true });
    mockFetchEndlessExtension.mockResolvedValueOnce([
      song("s1", { autoQueued: true }),
    ]);
    playTracks([song("s")], 0);
    const { reload, stop } = handlers();

    advanceAfterTrackEnd({ reload, stop });
    await flush();

    expect(ids()).toEqual(["s1"]);
    expect(useQueue.getState().getCurrent()?.id).toBe("s1");
  });
});

describe("endless playback keeps the prefetch window filled (issue #324)", () => {
  const batch = (prefix: string, count: number) =>
    Array.from({ length: count }, (_, i) =>
      song(`${prefix}${i + 1}`, { autoQueued: true }),
    );

  beforeEach(() => {
    mockConnectionType = "wifi";
    useAppBase.setState({
      trackCacheEnabled: true,
      trackCacheCount: 5,
      trackCacheOnCellular: false,
    });
  });

  test("extends from the last queued track once fewer than the cache count are ahead", async () => {
    mockFetchEndlessExtension.mockResolvedValueOnce(batch("x", 3));
    playTracks([song("a"), song("b"), song("c"), song("d")], 0);
    emitStatus({ playing: true, currentTime: 5, duration: 240 });
    await flush();

    expect(mockFetchEndlessExtension).toHaveBeenCalledTimes(1);
    expect(mockFetchEndlessExtension.mock.calls[0][0].id).toBe("d");
    expect(ids()).toEqual(["a", "b", "c", "d", "x1", "x2", "x3"]);
  });

  test("keeps extending from each new tail until the window is full", async () => {
    mockFetchEndlessExtension
      .mockResolvedValueOnce(batch("x", 2))
      .mockResolvedValueOnce(batch("y", 4));
    playTracks([song("a")], 0);
    emitStatus({ playing: true, currentTime: 5, duration: 240 });
    await flush();
    emitStatus({ playing: true, currentTime: 6, duration: 240 });
    await flush();
    emitStatus({ playing: true, currentTime: 7, duration: 240 });
    await flush();

    expect(mockFetchEndlessExtension).toHaveBeenCalledTimes(2);
    expect(mockFetchEndlessExtension.mock.calls[1][0].id).toBe("x2");
    expect(ids()).toEqual(["a", "x1", "x2", "y1", "y2", "y3", "y4"]);
  });

  test("leaves a queue alone while enough tracks are ahead", () => {
    playTracks(
      ["a", "b", "c", "d", "e", "f"].map((id) => song(id)),
      0,
    );
    emitStatus({ playing: true, currentTime: 230, duration: 240 });

    expect(mockFetchEndlessExtension).not.toHaveBeenCalled();
  });

  test("only waits for the end of the last track with the cache off", async () => {
    useAppBase.setState({ trackCacheEnabled: false });
    mockFetchEndlessExtension.mockResolvedValueOnce(batch("x", 1));
    playTracks([song("a"), song("b")], 1);
    emitStatus({ playing: true, currentTime: 5, duration: 240 });
    expect(mockFetchEndlessExtension).not.toHaveBeenCalled();

    emitStatus({ playing: true, currentTime: 225, duration: 240 });
    await flush();
    expect(ids()).toEqual(["a", "b", "x1"]);
  });

  test("gives the tail track its own try after an earlier empty extension", async () => {
    mockFetchEndlessExtension
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(batch("x", 5));
    playTracks([song("a"), song("b")], 0);
    emitStatus({ playing: true, currentTime: 5, duration: 240 });
    await flush();
    emitStatus({ playing: true, currentTime: 6, duration: 240 });
    await flush();
    expect(mockFetchEndlessExtension).toHaveBeenCalledTimes(1);

    useQueue.getState().next();
    emitStatus({ playing: true, currentTime: 5, duration: 240 });
    await flush();
    emitStatus({ playing: true, currentTime: 6, duration: 240 });
    await flush();

    expect(mockFetchEndlessExtension).toHaveBeenCalledTimes(2);
    expect(ids()).toEqual(["a", "b", "x1", "x2", "x3", "x4", "x5"]);
  });

  test("does not refetch an empty seed on every advance with played tracks removed", async () => {
    useQueue.setState({ removePlayed: true });
    mockFetchEndlessExtension.mockResolvedValue([]);
    playTracks(
      ["a", "b", "c", "d"].map((id) => song(id)),
      0,
    );
    emitStatus({ playing: true, currentTime: 5, duration: 240 });
    await flush();
    useQueue.getState().next();
    emitStatus({ playing: true, currentTime: 5, duration: 240 });
    await flush();
    useQueue.getState().next();
    emitStatus({ playing: true, currentTime: 5, duration: 240 });
    await flush();

    expect(ids()).toEqual(["c", "d"]);
    expect(mockFetchEndlessExtension).toHaveBeenCalledTimes(1);
  });

  test("drops an extension that lands after a new queue started", async () => {
    let resolveFetch: (tracks: QueueTrack[]) => void = () => {};
    mockFetchEndlessExtension
      .mockReturnValueOnce(
        new Promise<QueueTrack[]>((resolve) => {
          resolveFetch = resolve;
        }),
      )
      .mockResolvedValue([]);
    playTracks([song("a"), song("b")], 0);
    emitStatus({ playing: true, currentTime: 5, duration: 240 });
    playTracks(
      ["n1", "n2", "n3", "n4", "n5", "n6"].map((id) => song(id)),
      0,
    );

    resolveFetch(batch("x", 3));
    await flush();

    expect(ids()).toEqual(["n1", "n2", "n3", "n4", "n5", "n6"]);
  });

  test("waits for the end of the last track on cellular without cellular caching", () => {
    mockConnectionType = "cellular";
    playTracks([song("a"), song("b")], 0);
    emitStatus({ playing: true, currentTime: 5, duration: 240 });

    expect(mockFetchEndlessExtension).not.toHaveBeenCalled();
  });

  test("fills the window even when the engine reports no duration", async () => {
    mockFetchEndlessExtension.mockResolvedValueOnce(batch("x", 5));
    playTracks([song("a")], 0);
    emitStatus({ playing: true, currentTime: 5, duration: 0 });
    await flush();

    expect(ids()).toEqual(["a", "x1", "x2", "x3", "x4", "x5"]);
  });

  test("never extends from an internet radio station", () => {
    playTracks([song("station", { isRadio: true })], 0);
    emitStatus({ playing: true, currentTime: 5, duration: 0 });

    expect(mockFetchEndlessExtension).not.toHaveBeenCalled();
  });

  test("retries a failed extension once playback reaches another track", async () => {
    mockFetchEndlessExtension
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(batch("x", 5));
    playTracks([song("a"), song("b")], 0);
    emitStatus({ playing: true, currentTime: 5, duration: 240 });
    await flush();
    emitStatus({ playing: true, currentTime: 6, duration: 240 });
    await flush();
    expect(mockFetchEndlessExtension).toHaveBeenCalledTimes(1);

    useQueue.getState().next();
    emitStatus({ playing: true, currentTime: 5, duration: 240 });
    await flush();

    expect(mockFetchEndlessExtension).toHaveBeenCalledTimes(2);
    expect(ids()).toEqual(["a", "b", "x1", "x2", "x3", "x4", "x5"]);
  });

  test("never queues a track twice when the listener queued it during the fetch", async () => {
    let resolveFetch: (tracks: QueueTrack[]) => void = () => {};
    mockFetchEndlessExtension.mockReturnValueOnce(
      new Promise<QueueTrack[]>((resolve) => {
        resolveFetch = resolve;
      }),
    );
    playTracks([song("a"), song("b")], 0);
    emitStatus({ playing: true, currentTime: 5, duration: 240 });
    useQueue.getState().addToQueue(song("x2"));

    resolveFetch(batch("x", 3));
    await flush();

    expect(ids()).toEqual(["a", "x2", "b", "x1", "x3"]);
  });

  test("drops an extension when another one took over the tail", async () => {
    let resolveFetch: (tracks: QueueTrack[]) => void = () => {};
    mockFetchEndlessExtension.mockReturnValueOnce(
      new Promise<QueueTrack[]>((resolve) => {
        resolveFetch = resolve;
      }),
    );
    playTracks([song("a")], 0);
    emitStatus({ playing: true, currentTime: 5, duration: 240 });
    useQueue.getState().enqueueEnd([song("y1"), song("y2")]);

    resolveFetch(batch("x", 3));
    await flush();

    expect(ids()).toEqual(["a", "y1", "y2"]);
  });

  test("waits for track radio to fill the queue behind its seed", async () => {
    let resolveRadio: (tracks: QueueTrack[]) => void = () => {};
    mockFetchEndlessExtension.mockReturnValueOnce(
      new Promise<QueueTrack[]>((resolve) => {
        resolveRadio = resolve;
      }),
    );
    const started = startTrackRadio(song("r"));
    emitStatus({ playing: true, currentTime: 5, duration: 240 });
    expect(mockFetchEndlessExtension).toHaveBeenCalledTimes(1);

    resolveRadio(batch("x", 6));
    await started;
    emitStatus({ playing: true, currentTime: 6, duration: 240 });

    expect(mockFetchEndlessExtension).toHaveBeenCalledTimes(1);
    expect(ids()).toEqual(["r", "x1", "x2", "x3", "x4", "x5", "x6"]);
  });

  test("stops holding back once the listener leaves a loading track radio", async () => {
    mockFetchEndlessExtension
      .mockReturnValueOnce(new Promise<QueueTrack[]>(() => {}))
      .mockResolvedValueOnce(batch("x", 5));
    void startTrackRadio(song("r"));
    playTracks([song("a")], 0);
    emitStatus({ playing: true, currentTime: 5, duration: 240 });
    await flush();

    expect(mockFetchEndlessExtension).toHaveBeenCalledTimes(2);
    expect(ids()).toEqual(["a", "x1", "x2", "x3", "x4", "x5"]);
  });

  test("fills the window while casting too", async () => {
    remote.active = true;
    mockFetchEndlessExtension.mockResolvedValueOnce(batch("x", 5));
    playTracks([song("a")], 0);
    remoteUpdate({ playing: true, currentTime: 5, duration: 240 });
    await flush();

    expect(ids()).toEqual(["a", "x1", "x2", "x3", "x4", "x5"]);
  });
});
