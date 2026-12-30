// The wear session runs from index.js, not from a React component (a headless
// Android Auto boot mounts nothing, and swiping the app away with music playing
// unmounts everything). That buys the two properties these tests pin down: it
// must not publish before the scoped stores are restored — an un-hydrated queue
// would overwrite the watch's retained state with an empty one — and starting it
// twice must not wire it twice.

import type { CommandPayload } from "@/services/wear/protocol";

type Track = {
  id: string;
  title?: string;
  artist?: string;
  album?: string;
  duration?: number;
  artwork?: string;
  isRadio?: boolean;
};

const mockBridge = {
  available: true,
  notifyReady: jest.fn(),
  putState: jest.fn(),
  putQueue: jest.fn(),
  putArtwork: jest.fn(),
  sendProgress: jest.fn(),
  clearState: jest.fn(),
  canStartPlayback: jest.fn(),
  askForPhoneTap: jest.fn(),
  dismissPhoneTap: jest.fn(),
  getConnectedNodes: jest.fn(),
  onCommand: jest.fn(),
  onConnection: jest.fn(),
};

let mockQueueState: {
  queue: Track[];
  currentIndex: number | null;
  shuffle: boolean;
  repeatMode: "off" | "all" | "one";
  getCurrent: () => Track | null;
  setCurrentIndex: jest.Mock;
};

const resetQueue = (tracks: Track[] = []) => {
  mockQueueState = {
    queue: tracks,
    currentIndex: tracks.length ? 0 : null,
    shuffle: false,
    repeatMode: "off",
    getCurrent: () =>
      mockQueueState.currentIndex == null
        ? null
        : (mockQueueState.queue[mockQueueState.currentIndex] ?? null),
    setCurrentIndex: jest.fn(),
  };
};
resetQueue();

let mockHydrate: () => Promise<void>;

jest.mock("@/services/wear/bridge", () => ({
  WearBridge: {
    get available() {
      return mockBridge.available;
    },
    notifyReady: () => mockBridge.notifyReady(),
    putState: (...a: unknown[]) => mockBridge.putState(...a),
    putQueue: (...a: unknown[]) => mockBridge.putQueue(...a),
    putArtwork: (...a: unknown[]) => mockBridge.putArtwork(...a),
    sendProgress: (...a: unknown[]) => mockBridge.sendProgress(...a),
    clearState: (...a: unknown[]) => mockBridge.clearState(...a),
    canStartPlayback: () => mockBridge.canStartPlayback(),
    askForPhoneTap: (...a: unknown[]) => mockBridge.askForPhoneTap(...a),
    dismissPhoneTap: () => mockBridge.dismissPhoneTap(),
    getConnectedNodes: () => mockBridge.getConnectedNodes(),
    onCommand: (h: unknown) => mockBridge.onCommand(h),
    onConnection: (h: unknown) => mockBridge.onConnection(h),
  },
}));

const mockEnsureArtworkCached = jest.fn();
jest.mock("@/services/lockScreenArtwork", () => ({
  ensureArtworkCached: (url: string) => mockEnsureArtworkCached(url),
}));

const mockLoadImageColors = jest.fn();
jest.mock("@/hooks/useImageColors", () => ({
  loadImageColors: (url: string) => mockLoadImageColors(url),
}));

jest.mock("@/services/serverHeaders", () => ({
  requestHeadersForUrl: () => undefined,
}));

jest.mock("@/utils/artwork", () => ({
  queueTrackArtwork: (track: Track) => track.artwork,
}));

let mockLanguage = "en";
let mockLanguageListener: () => void = () => {};
jest.mock("@/config/i18n", () => ({
  __esModule: true,
  default: {
    t: (key: string) => key,
    get language() {
      return mockLanguage;
    },
    on: (_event: string, listener: () => void) => {
      mockLanguageListener = listener;
    },
  },
}));

let mockRemoteTarget: object | null = null;
jest.mock("@/services/playback/remoteTarget", () => ({
  activeRemoteTarget: () => mockRemoteTarget,
}));

jest.mock("@/services/startupHydration", () => ({
  applyStartupLocale: jest.fn(),
  hydratePlaybackStores: () => mockHydrate(),
}));

jest.mock("@/services/player", () => ({
  configurePlayback: jest.fn(async () => {}),
  play: jest.fn(),
  pause: jest.fn(),
  seekTo: jest.fn(),
  skipNext: jest.fn(),
  skipPrevious: jest.fn(),
}));

let mockPlaying = true;
jest.mock("@/hooks/player/playbackSnapshot", () => ({
  getPlaybackSnapshot: () => ({
    playing: mockPlaying,
    buffering: true,
    currentTime: 12,
    duration: 300,
  }),
  subscribePlaybackState: jest.fn(() => () => {}),
}));

jest.mock("@/stores/queue", () => ({
  __esModule: true,
  default: {
    getState: () => mockQueueState,
    subscribe: jest.fn(() => () => {}),
  },
}));

let mockAuth = { isAuthenticated: true, scope: "scope" };
let mockAuthListener: () => void = () => {};
jest.mock("@/stores/auth", () => ({
  currentAuthScope: () => mockAuth.scope,
  useAuthBase: {
    getState: () => mockAuth,
    subscribe: (listener: () => void) => {
      mockAuthListener = listener;
      return () => {};
    },
  },
}));

/** Fresh module registry, so the module-level `started` guard resets. */
const loadSession = () => {
  jest.resetModules();
  return require("@/services/wear/session").startWearSession as () => void;
};

/** Lets every already-resolved promise in the wiring chain settle. */
const flush = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};

const song = (id: string): Track => ({ id, title: id, duration: 300 });

const lastCommandHandler = () =>
  mockBridge.onCommand.mock.calls.at(-1)?.[0] as (
    c: CommandPayload,
    tapped?: boolean,
  ) => void;

beforeEach(() => {
  jest.clearAllMocks();
  mockBridge.available = true;
  mockBridge.canStartPlayback.mockReturnValue(true);
  mockBridge.askForPhoneTap.mockReturnValue(true);
  mockPlaying = true;
  mockLanguage = "en";
  mockAuth = { isAuthenticated: true, scope: "scope" };
  mockRemoteTarget = null;
  mockBridge.getConnectedNodes.mockResolvedValue(["node-1"]);
  mockHydrate = async () => {};
  mockEnsureArtworkCached.mockResolvedValue("file:///cover");
  mockLoadImageColors.mockResolvedValue({
    platform: "android",
    muted: "#5A6FA8",
  });
  resetQueue([song("a"), song("b")]);
});

describe("wear session startup", () => {
  it("publishes nothing until the scoped stores are hydrated", async () => {
    let release: (() => void) | undefined;
    const hydrated = new Promise<void>((resolve) => {
      release = resolve;
    });
    mockHydrate = () => hydrated;

    loadSession()();
    await flush();

    // Not even discovery: an empty queue must never reach the watch.
    expect(mockBridge.getConnectedNodes).not.toHaveBeenCalled();
    expect(mockBridge.putState).not.toHaveBeenCalled();
    expect(mockBridge.putQueue).not.toHaveBeenCalled();

    release?.();
    await flush();

    expect(mockBridge.putState).toHaveBeenCalledTimes(1);
    expect(mockBridge.putState.mock.calls[0][0]).toMatchObject({
      track: { id: "a" },
      isPlaying: true,
    });
    expect(mockBridge.putQueue.mock.calls[0][0]).toMatchObject({
      currentIndex: 0,
      total: 2,
      tracks: [{ id: "a" }, { id: "b" }],
    });
  });

  it("follows the songs a radio station announces", async () => {
    const station = { id: "r", title: "91.3 WYEP", isRadio: true };
    resetQueue([station]);
    loadSession()();
    await flush();
    mockBridge.putState.mockClear();

    const store = require("@/stores/radioNowPlaying").default;
    for (const title of ["Hound", "Alive And Kicking"]) {
      store.getState().setSong({ stationId: "r", title });
      expect(mockBridge.putState.mock.lastCall?.[0]).toMatchObject({
        track: { id: "r", title, artist: "91.3 WYEP" },
      });
    }
    expect(mockBridge.putState).toHaveBeenCalledTimes(2);
  });

  it("takes parked commands only once playback is restored", async () => {
    let release: (() => void) | undefined;
    mockHydrate = () =>
      new Promise<void>((resolve) => {
        release = resolve;
      });

    loadSession()();
    await flush();
    // Native keeps the tap that booted JS until this is called, so calling it
    // early would run "play" against an empty queue.
    expect(mockBridge.notifyReady).not.toHaveBeenCalled();

    release?.();
    await flush();

    expect(mockBridge.notifyReady).toHaveBeenCalledTimes(1);
    expect(mockBridge.onCommand.mock.invocationCallOrder[0]).toBeLessThan(
      mockBridge.notifyReady.mock.invocationCallOrder[0],
    );
  });

  it("answers a tap even when the capability lookup found no watch", async () => {
    mockBridge.getConnectedNodes.mockResolvedValue([]);
    loadSession()();
    await flush();
    lastCommandHandler()({ v: 1, action: "play" });

    expect(mockBridge.putState).toHaveBeenCalledTimes(1);
  });

  it("stays wired once when started twice", async () => {
    const start = loadSession();
    start();
    start();
    await flush();

    expect(mockBridge.getConnectedNodes).toHaveBeenCalledTimes(1);
    expect(mockBridge.onCommand).toHaveBeenCalledTimes(1);
    expect(mockBridge.putState).toHaveBeenCalledTimes(1);
  });

  it("does nothing at all without the native module", async () => {
    mockBridge.available = false;
    loadSession()();
    await flush();

    expect(mockBridge.getConnectedNodes).not.toHaveBeenCalled();
    expect(mockBridge.putState).not.toHaveBeenCalled();
  });

  it("publishes nothing while no watch is reachable", async () => {
    mockBridge.getConnectedNodes.mockResolvedValue([]);
    loadSession()();
    await flush();

    expect(mockBridge.putState).not.toHaveBeenCalled();
    expect(mockBridge.putQueue).not.toHaveBeenCalled();
  });
});

describe("wear session account changes", () => {
  const switchTo = (auth: typeof mockAuth) => {
    mockBridge.putState.mockClear();
    mockBridge.putQueue.mockClear();
    mockAuth = auth;
    mockAuthListener();
  };

  it.each(["", "scope"])(
    "clears the watch and says so on sign-out (scope %p)",
    async (scope) => {
      loadSession()();
      await flush();
      switchTo({ isAuthenticated: false, scope });

      expect(mockBridge.clearState).toHaveBeenCalledTimes(1);
      expect(mockBridge.putState).toHaveBeenCalledTimes(1);
      expect(mockBridge.putState.mock.calls[0][0]).toMatchObject({
        track: null,
        artworkKey: null,
        isPlaying: false,
        signedOut: true,
      });
      expect(mockBridge.putQueue).not.toHaveBeenCalled();
    },
  );

  it("never shows the previous account's track after a switch", async () => {
    loadSession()();
    await flush();
    switchTo({ isAuthenticated: true, scope: "other" });

    expect(mockBridge.putState).toHaveBeenCalledTimes(1);
    const state = mockBridge.putState.mock.calls[0][0];
    expect(state).toMatchObject({ track: null, artworkKey: null });
    expect(state.signedOut).toBeUndefined();
  });
});

describe("wear session language", () => {
  it("sends the language picked in Wavio, and again when it changes", async () => {
    mockLanguage = "fr";
    loadSession()();
    await flush();
    expect(mockBridge.putState.mock.calls.at(-1)?.[0].locale).toBe("fr");

    mockBridge.putState.mockClear();
    mockLanguage = "pt-BR";
    mockLanguageListener();
    expect(mockBridge.putState).toHaveBeenCalledTimes(1);
    expect(mockBridge.putState.mock.calls[0][0].locale).toBe("pt-BR");
  });
});

describe("wear session subscription lease", () => {
  it("resyncs and ticks on subscribe, but treats a renewal as free", async () => {
    loadSession()();
    await flush();
    const command = lastCommandHandler();
    mockBridge.putState.mockClear();
    mockBridge.putQueue.mockClear();

    jest.useFakeTimers();
    try {
      command({ v: 1, action: "subscribe" });
      // A watch that just opened its player gets the truth immediately rather
      // than waiting for the next change.
      expect(mockBridge.putState).toHaveBeenCalledTimes(1);
      expect(mockBridge.putQueue).toHaveBeenCalledTimes(1);

      await jest.advanceTimersByTimeAsync(1200);
      expect(mockBridge.sendProgress).toHaveBeenCalledTimes(2);
      expect(mockBridge.sendProgress.mock.calls[0][0].buffering).toBe(true);

      mockBridge.putState.mockClear();
      mockBridge.putQueue.mockClear();
      command({ v: 1, action: "subscribe" });
      expect(mockBridge.putState).not.toHaveBeenCalled();
      expect(mockBridge.putQueue).not.toHaveBeenCalled();

      // Unsubscribing stops the traffic outright.
      command({ v: 1, action: "unsubscribe" });
      mockBridge.sendProgress.mockClear();
      await jest.advanceTimersByTimeAsync(2000);
      expect(mockBridge.sendProgress).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it("ticks for a watch the capability lookup missed", async () => {
    mockBridge.getConnectedNodes.mockResolvedValue([]);
    loadSession()();
    await flush();

    jest.useFakeTimers();
    try {
      lastCommandHandler()({ v: 1, action: "subscribe" });
      await jest.advanceTimersByTimeAsync(1200);
      expect(mockBridge.sendProgress).toHaveBeenCalledTimes(2);
    } finally {
      jest.useRealTimers();
    }
  });
});

describe("wear session queue taps", () => {
  it("moves within the queue instead of replacing it", async () => {
    loadSession()();
    await flush();
    lastCommandHandler()({ v: 1, action: "seekToIndex", value: 1, id: "b" });

    expect(mockQueueState.setCurrentIndex).toHaveBeenCalledWith(1);
  });

  it("follows the tapped track when the queue moved under the watch", async () => {
    loadSession()();
    await flush();
    mockQueueState.queue = [song("new"), song("a"), song("b")];
    lastCommandHandler()({ v: 1, action: "seekToIndex", value: 1, id: "b" });
    expect(mockQueueState.setCurrentIndex).toHaveBeenCalledWith(2);

    mockQueueState.setCurrentIndex.mockClear();
    lastCommandHandler()({ v: 1, action: "seekToIndex", value: 1, id: "gone" });
    expect(mockQueueState.setCurrentIndex).not.toHaveBeenCalled();
  });
});

describe("wear session artwork", () => {
  const url = "https://music.test/rest/getCoverArt?id=al-1&u=me&t=token&s=salt";

  it("identifies the cover without the credentials its URL carries", async () => {
    resetQueue([{ ...song("a"), artwork: url }]);
    loadSession()();
    await flush();

    const { key, fileUri } = mockBridge.putArtwork.mock.calls[0][0];
    expect(fileUri).toBe("file:///cover");
    expect(mockBridge.putState.mock.calls[0][0].artworkKey).toBe(key);
    expect(JSON.stringify(mockBridge.putState.mock.calls)).not.toMatch(
      /token|salt|music\.test/,
    );
  });

  it("sends the player's tint with the cover, read from the local copy", async () => {
    resetQueue([{ ...song("a"), artwork: url }]);
    loadSession()();
    await flush();
    expect(mockLoadImageColors).toHaveBeenCalledWith("file:///cover");
    expect(mockBridge.putArtwork.mock.calls[0][0].tint).toBe("#5A6FA8");
  });

  it("still sends a cover whose colours can't be read", async () => {
    resetQueue([{ ...song("a"), artwork: url }]);
    mockLoadImageColors.mockRejectedValueOnce(new Error("unreadable"));
    loadSession()();
    await flush();
    expect(mockBridge.putArtwork.mock.calls[0][0]).toMatchObject({
      fileUri: "file:///cover",
      tint: null,
    });
  });

  it("tries a cover that failed to load again", async () => {
    resetQueue([{ ...song("a"), artwork: url }]);
    mockEnsureArtworkCached.mockResolvedValueOnce(undefined);
    loadSession()();
    await flush();
    expect(mockBridge.putArtwork.mock.calls[0][0].fileUri).toBeNull();

    const playback = require("@/hooks/player/playbackSnapshot") as {
      subscribePlaybackState: jest.Mock;
    };
    playback.subscribePlaybackState.mock.calls.at(-1)?.[0]();
    await flush();
    expect(mockBridge.putArtwork.mock.calls.at(-1)?.[0].fileUri).toBe(
      "file:///cover",
    );
  });
});

describe("wear session when Android refuses the music", () => {
  const player = () =>
    require("@/services/player") as Record<
      "play" | "pause" | "skipNext",
      jest.Mock
    >;
  const playbackChanged = () => {
    const playback = require("@/hooks/player/playbackSnapshot") as {
      subscribePlaybackState: jest.Mock;
    };
    playback.subscribePlaybackState.mock.calls.at(-1)?.[0]();
  };
  const lastState = () => mockBridge.putState.mock.calls.at(-1)?.[0];

  beforeEach(() => {
    mockPlaying = false;
    mockBridge.canStartPlayback.mockReturnValue(false);
  });

  it("holds the command behind a notification and tells the watch", async () => {
    loadSession()();
    await flush();
    lastCommandHandler()({ v: 1, action: "next" });

    expect(player().skipNext).not.toHaveBeenCalled();
    expect(mockBridge.askForPhoneTap.mock.calls[0][0]).toEqual({
      v: 1,
      action: "next",
    });
    expect(lastState().phoneTap).toBe("notification");
  });

  it("asks to open the app when notifications are off", async () => {
    mockBridge.askForPhoneTap.mockReturnValue(false);
    loadSession()();
    await flush();
    lastCommandHandler()({ v: 1, action: "play" });

    expect(lastState().phoneTap).toBe("app");
  });

  it("runs the command, and plays, once the notification is tapped", async () => {
    loadSession()();
    await flush();
    lastCommandHandler()({ v: 1, action: "next" }, true);

    expect(mockBridge.askForPhoneTap).not.toHaveBeenCalled();
    expect(player().skipNext).toHaveBeenCalledTimes(1);
    expect(player().play).toHaveBeenCalledTimes(1);
  });

  it("keeps the message through a resync, until the music starts", async () => {
    loadSession()();
    await flush();
    lastCommandHandler()({ v: 1, action: "play" });
    lastCommandHandler()({ v: 1, action: "subscribe" });
    expect(lastState().phoneTap).toBe("notification");

    mockPlaying = true;
    playbackChanged();
    expect(mockBridge.dismissPhoneTap).toHaveBeenCalledTimes(1);
    expect(lastState().phoneTap).toBeUndefined();
  });

  it("drops the message once the notification has expired", async () => {
    loadSession()();
    await flush();
    lastCommandHandler()({ v: 1, action: "play" });
    const now = jest.spyOn(Date, "now").mockReturnValue(Date.now() + 601_000);
    try {
      playbackChanged();
      expect(lastState().phoneTap).toBeUndefined();
    } finally {
      now.mockRestore();
    }
  });

  it("asks after all when the start it let through didn't play", async () => {
    mockBridge.canStartPlayback.mockReturnValueOnce(true);
    loadSession()();
    await flush();

    jest.useFakeTimers();
    try {
      lastCommandHandler()({ v: 1, action: "next" });
      expect(player().skipNext).toHaveBeenCalledTimes(1);
      expect(mockBridge.askForPhoneTap).not.toHaveBeenCalled();

      await jest.advanceTimersByTimeAsync(1100);
      // The track already changed, so only the playing is left to ask for.
      expect(mockBridge.askForPhoneTap.mock.calls[0][0]).toEqual({
        v: 1,
        action: "play",
      });
      expect(lastState().phoneTap).toBe("notification");
    } finally {
      jest.useRealTimers();
    }
  });

  it("asks nothing after a start the user has since paused", async () => {
    mockBridge.canStartPlayback.mockReturnValueOnce(true);
    loadSession()();
    await flush();

    jest.useFakeTimers();
    try {
      lastCommandHandler()({ v: 1, action: "play" });
      lastCommandHandler()({ v: 1, action: "pause" });
      await jest.advanceTimersByTimeAsync(1100);
      expect(mockBridge.askForPhoneTap).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it("never checks while playing, casting or with nothing to play", async () => {
    loadSession()();
    await flush();
    const command = lastCommandHandler();

    mockPlaying = true;
    command({ v: 1, action: "next" });
    mockPlaying = false;
    mockRemoteTarget = {};
    command({ v: 1, action: "play" });
    mockRemoteTarget = null;
    command({ v: 1, action: "pause" });
    resetQueue([]);
    command({ v: 1, action: "play" });

    expect(mockBridge.canStartPlayback).not.toHaveBeenCalled();
    expect(mockBridge.askForPhoneTap).not.toHaveBeenCalled();
  });
});
