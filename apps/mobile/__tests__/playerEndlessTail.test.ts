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
jest.mock("@/services/network", () => ({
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

import { playTracks } from "@/services/player";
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

const flush = () => new Promise((resolve) => setImmediate(resolve));
const ids = () => useQueue.getState().queue.map((track) => track.id);

beforeAll(() => {
  useQueue.persist.rehydrate();
});

beforeEach(() => {
  jest.clearAllMocks();
  useAppBase.setState({ endlessPlaybackEnabled: true });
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
