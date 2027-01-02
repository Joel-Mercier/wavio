// End-to-end through services/player.ts: a streamed track whose connection was
// down for longer than the engine's buffer errors out at position 0. It must
// carry on from where it stopped, by itself when the connection returns (only
// if it was playing, and the outage was short enough), or on the user's play.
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
  streamUrl: (
    id: string,
    opts?: { timeOffset?: number; forceTranscode?: boolean },
  ) =>
    `https://server/stream/${id}?offset=${opts?.timeOffset ?? 0}&transcode=${opts?.forceTranscode ?? false}`,
  trackTranscodeInfo: () => ({ active: false, fromLabel: null, toLabel: null }),
}));
jest.mock("@/services/backend/mediaAnnotation", () => ({
  scrobble: jest.fn(async () => undefined),
}));
jest.mock("@/services/endlessRadio", () => ({
  fetchEndlessExtension: jest.fn(async () => []),
}));
jest.mock("@/services/network", () => {
  const listeners = new Set<() => void>();
  const state = { online: true };
  // biome-ignore lint/suspicious/noExplicitAny: test-only handle on connectivity
  (globalThis as any).__net = {
    set: (online: boolean) => {
      state.online = online;
      for (const cb of listeners) cb();
    },
  };
  return {
    getIsOnline: () => state.online,
    getServerReachable: () => state.online,
    getIsUnmeteredNetwork: () => true,
    getIsEffectivelyOnline: () => state.online,
    probeServer: jest.fn(async () => undefined),
    subscribeRouteSwap: jest.fn(() => jest.fn()),
    subscribeUnmeteredNetwork: jest.fn(() => jest.fn()),
    subscribeConnectionType: jest.fn(() => jest.fn()),
    subscribeEffectiveOnline: (cb: () => void) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    USER_AGENT: "test",
  };
});
jest.mock("@/services/offline/downloadDestination", () => ({
  ...jest.requireActual("@/services/offline/downloadDestination"),
  downloadedFileIsReadable: () => true,
}));
jest.mock("@/config/i18n", () => ({
  __esModule: true,
  default: { t: (key: string) => key, language: "en" },
  applyZodLocale: jest.fn(),
}));

import {
  OUTAGE_AUTO_RESUME_MAX_MS,
  resetOutageResumeForTests,
} from "@/services/outageResume";
import {
  __resetDecodeFallbacks,
  clearTranscodeRetried,
  noteTranscodeRetried,
} from "@/services/playback/decodeFallback";
import {
  pause,
  play,
  playTracks,
  seekTo,
  startLoadedSourceWatch,
  togglePlayPause,
} from "@/services/player";
import { armResume } from "@/services/resumePositions";
import useOffline, { type OfflineTrack } from "@/stores/offline";
import useQueue, { type QueueTrack } from "@/stores/queue";

// biome-ignore lint/suspicious/noExplicitAny: test-only handle on the engine
const player = (globalThis as any).__audioPlayer;
// biome-ignore lint/suspicious/noExplicitAny: test-only handle on connectivity
const net = (globalThis as any).__net;
const emitStatus = (status: Record<string, unknown>) =>
  // biome-ignore lint/suspicious/noExplicitAny: test-only handle on the engine
  (globalThis as any).__audioListeners.get("playbackStatusUpdate")({
    playing: false,
    currentTime: 0,
    duration: 0,
    didJustFinish: false,
    ...status,
  });

const song = (id: string): QueueTrack =>
  ({
    id,
    url: `https://server/stream/${id}`,
    title: id,
    duration: 1200,
  }) as QueueTrack;

// The fresh source starts at `seconds`: a seekable one is seeked there, a
// transcoded one is requested from that offset (the retry after a generic
// "Source error" forces the transcode).
function expectReloadedAt(seconds: number) {
  expect(player.replace).toHaveBeenCalledTimes(1);
  const seeked = player.seekTo.mock.calls.some(
    ([at]: [number]) => at === seconds,
  );
  const offset = JSON.stringify(player.replace.mock.calls).includes(
    `offset=${seconds}`,
  );
  expect(seeked || offset).toBe(true);
}

let stopWatch: () => void;
let nowSpy: jest.SpyInstance;
let now = 1_000_000;

// Plays "a" to `at` seconds, then the connection drops and the engine fails
// the stream the way it does when its buffer runs dry. With the track's one
// transcode retry already spent, the failure leaves the dead source loaded.
function dropMidTrack(at: number, { playing = true, retrySpent = false } = {}) {
  if (retrySpent) noteTranscodeRetried("a");
  playTracks([song("a")], 0);
  player.playing = playing;
  emitStatus({
    playing,
    currentTime: at,
    duration: 1200,
    playbackState: "ready",
  });
  net.set(false);
  player.playing = false;
  emitStatus({
    playing: false,
    currentTime: 0,
    error: "Source error",
    playbackState: "idle",
  });
  if (retrySpent) clearTranscodeRetried("a");
  player.replace.mockClear();
  player.seekTo.mockClear();
  player.play.mockClear();
}

// The app's launch: rehydrating the queue ends the player's pre-launch mode, and
// every later load behaves as in a running app.
beforeAll(() => {
  useQueue.persist.rehydrate();
});

beforeEach(() => {
  jest.clearAllMocks();
  resetOutageResumeForTests();
  __resetDecodeFallbacks();
  now = 1_000_000;
  nowSpy = jest.spyOn(Date, "now").mockImplementation(() => now);
  useQueue.setState({
    queue: [],
    currentIndex: null,
    removePlayed: true,
    repeatMode: "off",
    shuffle: false,
    originalOrderIds: null,
    source: null,
  });
  player.currentTime = 0;
  player.duration = 0;
  player.playing = false;
  player.currentStatus = { playbackState: "ready" };
  armResume(null);
  useOffline.setState({ downloadedTracks: {} } as never);
  net.set(true);
  stopWatch = startLoadedSourceWatch();
});

afterEach(() => {
  stopWatch();
  nowSpy.mockRestore();
});

describe("a stream that died while the server was away", () => {
  test("reloads at the position it stopped and plays when the server returns", () => {
    dropMidTrack(300);
    now += 3 * 60 * 1000;
    net.set(true);
    expectReloadedAt(300);
    expect(player.play).toHaveBeenCalled();
  });

  test("resumes the original stream, not the transcode the failure fell back to", () => {
    dropMidTrack(300);
    net.set(true);
    const urls = JSON.stringify(player.replace.mock.calls);
    expect(urls).toContain("transcode=false");
    expect(urls).not.toContain("transcode=true");
  });

  test("only tries once per outage", () => {
    dropMidTrack(300);
    net.set(true);
    player.replace.mockClear();
    net.set(false);
    net.set(true);
    expect(player.replace).not.toHaveBeenCalled();
  });

  test("a pause pressed while the stream is dead keeps it from starting by itself", () => {
    dropMidTrack(300);
    pause();
    net.set(true);
    expect(player.replace).not.toHaveBeenCalled();
    // ...but the position is still there for the user's next play.
    togglePlayPause();
    expectReloadedAt(300);
  });

  test("a server that is up but keeps failing is retried once, not on every flap", () => {
    dropMidTrack(300);
    now += 5 * 60 * 1000;
    net.set(true); // the one automatic attempt: reloads, and fails again
    expect(player.replace).toHaveBeenCalledTimes(1);
    emitStatus({
      playing: false,
      currentTime: 0,
      error: "Source error",
      playbackState: "idle",
    });
    player.replace.mockClear();
    now += 6 * 60 * 1000; // 11 min since the first drop
    net.set(false);
    net.set(true);
    expect(player.replace).not.toHaveBeenCalled();
  });

  test("does not start by itself when it was paused", () => {
    dropMidTrack(300, { playing: false });
    net.set(true);
    expect(player.replace).not.toHaveBeenCalled();
    expect(player.play).not.toHaveBeenCalled();
  });

  test("does not start by itself after the outage is too old", () => {
    dropMidTrack(300);
    now += OUTAGE_AUTO_RESUME_MAX_MS + 1000;
    net.set(true);
    expect(player.replace).not.toHaveBeenCalled();
  });

  test("a play press loads a fresh source at the stopped position, not 0", () => {
    dropMidTrack(300);
    now += OUTAGE_AUTO_RESUME_MAX_MS + 1000;
    togglePlayPause();
    expectReloadedAt(300);
    expect(player.play).toHaveBeenCalled();
  });

  test("a play from outside the app after the retry keeps the stop position", () => {
    dropMidTrack(300);
    player.playing = true;
    emitStatus({ playing: true, currentTime: 2, duration: 1200 });
    expect(player.replace).not.toHaveBeenCalled();
  });

  test("a play from outside the app that restarts at 0 is put back", () => {
    dropMidTrack(300, { retrySpent: true });
    now += OUTAGE_AUTO_RESUME_MAX_MS + 1000;
    // The lock screen's play button reaches the engine without going through
    // the player service: the dead source starts over from the beginning.
    player.playing = true;
    emitStatus({ playing: true, currentTime: 2, duration: 1200 });
    expectReloadedAt(300);
    expect(player.play).toHaveBeenCalled();
  });

  test("a seek by the user drops the record, so it is not pulled back", () => {
    dropMidTrack(300);
    seekTo(10);
    player.replace.mockClear();
    player.seekTo.mockClear();
    player.playing = true;
    emitStatus({ playing: true, currentTime: 10, duration: 1200 });
    expect(player.replace).not.toHaveBeenCalled();
  });

  test("a restart at 0 that fails again still remembers where it really stopped", () => {
    dropMidTrack(300, { retrySpent: true });
    player.playing = true;
    emitStatus({ playing: true, currentTime: 2, duration: 1200 });
    expectReloadedAt(300);
    player.playing = false;
    emitStatus({
      playing: false,
      currentTime: 0,
      error: "Source error",
      playbackState: "idle",
    });
    player.replace.mockClear();
    player.seekTo.mockClear();
    togglePlayPause();
    expectReloadedAt(300);
  });

  test("a retry that keeps its place is not reloaded again", () => {
    dropMidTrack(300);
    player.playing = true;
    emitStatus({ playing: true, currentTime: 299, duration: 1200 });
    expect(player.replace).not.toHaveBeenCalled();
  });

  test("is left alone when the user moved to another track", () => {
    dropMidTrack(300);
    playTracks([song("b")], 0);
    player.replace.mockClear();
    net.set(true);
    expect(player.replace).not.toHaveBeenCalled();
  });
});

describe("a track that did not fail", () => {
  test("plays on a play press without reloading", () => {
    playTracks([song("a")], 0);
    emitStatus({ playing: true, currentTime: 40, duration: 1200 });
    player.playing = false;
    player.replace.mockClear();
    togglePlayPause();
    expect(player.replace).not.toHaveBeenCalled();
    expect(player.play).toHaveBeenCalled();
  });
});

// A headset or car sending STOP to the media session leaves the engine idle
// without an error, where play alone does nothing (issue #365).
describe("a paused track whose engine went idle", () => {
  function stopWhilePaused(track: QueueTrack, at: number) {
    playTracks([track], 0);
    player.playing = true;
    emitStatus({ playing: true, currentTime: at, duration: 1200 });
    pause();
    player.playing = false;
    player.currentTime = at;
    player.currentStatus = { playbackState: "idle" };
    emitStatus({ currentTime: at, playbackState: "idle" });
    player.replace.mockClear();
    player.seekTo.mockClear();
    player.play.mockClear();
  }

  test.each([
    ["togglePlayPause", togglePlayPause],
    ["play", play],
  ])("%s loads it again where it stopped", (_name, press) => {
    stopWhilePaused(song("a"), 300);
    press();
    expectReloadedAt(300);
    expect(player.play).toHaveBeenCalled();
  });

  test("a seek made while it is idle is where it starts", () => {
    stopWhilePaused(song("a"), 300);
    seekTo(500);
    player.currentTime = 500;
    togglePlayPause();
    expectReloadedAt(500);
  });

  test("a track taken back to the start starts there, not where it last played", () => {
    stopWhilePaused(song("a"), 300);
    seekTo(0);
    player.currentTime = 0;
    player.seekTo.mockClear();
    togglePlayPause();
    expectReloadedAt(0);
    expect(player.seekTo).not.toHaveBeenCalledWith(300);
  });

  test("the engine is paused first, so the new source waits for play", () => {
    stopWhilePaused(song("a"), 300);
    player.pause.mockClear();
    togglePlayPause();
    const [paused] = player.pause.mock.invocationCallOrder;
    const [replaced] = player.replace.mock.invocationCallOrder;
    const [played] = player.play.mock.invocationCallOrder;
    expect(paused).toBeLessThan(replaced);
    expect(replaced).toBeLessThan(played);
  });

  test("a radio station reconnects without a seek", () => {
    stopWhilePaused({ ...song("r"), isRadio: true }, 300);
    togglePlayPause();
    expect(player.replace).toHaveBeenCalledTimes(1);
    expect(player.seekTo).not.toHaveBeenCalled();
    expect(player.play).toHaveBeenCalled();
  });

  test("a radio station stays loaded when the device is offline", () => {
    const station = { ...song("r"), url: "https://radio/live", isRadio: true };
    stopWhilePaused(station, 300);
    net.set(false);
    player.clearLockScreenControls.mockClear();
    togglePlayPause();
    expect(player.replace).toHaveBeenCalledTimes(1);
    expect(player.clearLockScreenControls).not.toHaveBeenCalled();
  });
});

describe("after the track plays again", () => {
  test("a retry that kept its place does not rewind a later pause and play", () => {
    dropMidTrack(300);
    player.playing = true;
    emitStatus({ playing: true, currentTime: 299, duration: 1200 });
    emitStatus({ playing: true, currentTime: 400, duration: 1200 });
    pause();
    player.playing = false;
    emitStatus({ playing: false, currentTime: 400, duration: 1200 });
    player.replace.mockClear();
    play();
    expect(player.replace).not.toHaveBeenCalled();
    expect(player.play).toHaveBeenCalled();
  });

  test("a later outage in the same track resumes from the later position", () => {
    dropMidTrack(300, { retrySpent: true });
    player.playing = true;
    emitStatus({ playing: true, currentTime: 299, duration: 1200 });
    emitStatus({ playing: true, currentTime: 600, duration: 1200 });
    net.set(false);
    player.playing = false;
    emitStatus({
      playing: false,
      currentTime: 0,
      error: "Source error",
      playbackState: "idle",
    });
    player.replace.mockClear();
    player.seekTo.mockClear();
    net.set(true);
    expectReloadedAt(600);
  });
});

describe("a stream that failed while the server stayed reachable", () => {
  // The original breaks at the same place every time (the file, not the
  // connection): the transcode fallback carries on from the stop position
  // instead of going back to the original.
  function failOriginalAt(at: number, id = "a") {
    playTracks([song(id)], 0);
    player.playing = true;
    emitStatus({
      playing: true,
      currentTime: at,
      duration: 1200,
      playbackState: "ready",
    });
    player.replace.mockClear();
    player.playing = false;
    emitStatus({
      playing: false,
      currentTime: 0,
      error: "Source error",
      playbackState: "idle",
    });
  }

  test("carries on with the transcode from the stop position, once", () => {
    failOriginalAt(300);
    for (let i = 0; i < 4; i++) {
      player.playing = true;
      emitStatus({ playing: true, currentTime: 0.5, duration: 1200 });
    }
    const urls = player.replace.mock.calls.map(([source]: [{ uri: string }]) =>
      JSON.stringify(source),
    );
    expect(urls).toHaveLength(1);
    expect(urls[0]).toContain("offset=300&transcode=true");
  });

  test("a track that broke while paused stays paused on the transcode", () => {
    playTracks([song("paused")], 0);
    player.playing = true;
    emitStatus({ playing: true, currentTime: 300, duration: 1200 });
    pause();
    player.playing = false;
    emitStatus({ playing: false, currentTime: 300, duration: 1200 });
    player.replace.mockClear();
    player.play.mockClear();
    emitStatus({
      playing: false,
      currentTime: 0,
      error: "Source error",
      playbackState: "idle",
    });
    expect(JSON.stringify(player.replace.mock.calls)).toContain(
      "offset=300&transcode=true",
    );
    expect(player.play).not.toHaveBeenCalled();
  });

  test("starts the transcode over when the track failed before it played", () => {
    playTracks([song("fresh")], 0);
    player.replace.mockClear();
    emitStatus({
      playing: false,
      currentTime: 0,
      error: "Source error",
      playbackState: "idle",
    });
    expect(JSON.stringify(player.replace.mock.calls)).toContain(
      "offset=0&transcode=true",
    );
  });

  test("starts the transcode over when a replay of the track failed at once", () => {
    playTracks([song("replay")], 0);
    player.playing = true;
    emitStatus({ playing: true, currentTime: 300, duration: 1200 });
    playTracks([song("b")], 0);
    playTracks([song("replay")], 0);
    player.replace.mockClear();
    player.playing = false;
    emitStatus({
      playing: false,
      currentTime: 0,
      error: "Source error",
      playbackState: "idle",
    });
    expect(JSON.stringify(player.replace.mock.calls)).toContain(
      "offset=0&transcode=true",
    );
    player.playing = true;
    emitStatus({ playing: true, currentTime: 0.5, duration: 1200 });
    expect(player.replace).toHaveBeenCalledTimes(1);
  });

  test("a download that breaks mid-play carries on from the stop position", () => {
    useOffline.setState({
      downloadedTracks: {
        dl: {
          id: "dl",
          title: "dl",
          duration: 1200,
          path: "/data/dl.flac",
          size: 1,
          downloadedAt: "2026-12-01T00:00:00Z",
          fileSuffix: "flac",
        } as OfflineTrack,
      },
    } as never);
    failOriginalAt(300, "dl");
    const urls = JSON.stringify(player.replace.mock.calls);
    expect(urls).toContain("stream/dl?offset=300&transcode=true");
  });

  test("resumes the original when the connection was lost after the failure", () => {
    failOriginalAt(300);
    net.set(false);
    player.replace.mockClear();
    net.set(true);
    const urls = JSON.stringify(player.replace.mock.calls);
    expect(urls).toContain("transcode=false");
    expect(urls).not.toContain("transcode=true");
  });
});

describe("while the server is still down", () => {
  test("a fallback load that is still buffering is not taken for a restart", () => {
    dropMidTrack(300);
    for (let i = 0; i < 3; i++) {
      player.playing = true;
      emitStatus({
        playing: true,
        isBuffering: true,
        currentTime: 0,
        duration: 0,
        playbackState: "buffering",
      });
      player.playing = false;
      emitStatus({
        playing: false,
        currentTime: 0,
        error: "Source error",
        playbackState: "idle",
      });
    }
    expect(player.replace).not.toHaveBeenCalled();
    net.set(true);
    expectReloadedAt(300);
    const urls = JSON.stringify(player.replace.mock.calls);
    expect(urls).toContain("transcode=false");
  });
});
