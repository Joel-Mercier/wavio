const mockSetQueue = jest.fn();
const mockSetNowPlaying = jest.fn();
const mockT = jest.fn((key: string, options?: object) =>
  options ? `${key} ${JSON.stringify(options)}` : key,
);
const mockSetPlaybackState = jest.fn();
const mockSetError = jest.fn();
const mockSetPlayerButtons = jest.fn();
const mockStopProgress = jest.fn();
const mockSubscribeProgress = jest.fn((_cb: () => void) => mockStopProgress);
let mockCarConnected = false;
let mockOnline = true;
let mockOnlineListener: (() => void) | undefined;
let mockCarListener: ((connected: boolean) => void) | undefined;
let mockQueueListener: ((state: object, prev: object) => void) | undefined;
let mockOfflineListener: ((state: object, prev: object) => void) | undefined;
let mockDownloaded: Record<string, true> = {};
let mockArtworkCache: Record<string, string> = {};
let mockQueueState: {
  queue: { id: string }[];
  currentIndex: number | null;
  shuffle: boolean;
  repeatMode: "off" | "all" | "one";
  getCurrent: () => { id: string; isRadio?: boolean } | null;
};
let mockSnapshot = { playing: true, buffering: false, currentTime: 0 };

jest.mock("@/services/carAuto/bridge", () => ({
  CarAutoBridge: {
    available: true,
    setQueue: (payload: unknown) => mockSetQueue(payload),
    setPlaybackState: (state: unknown) => mockSetPlaybackState(state),
    setNowPlaying: (payload: unknown) => mockSetNowPlaying(payload),
    setPlayerButtons: (buttons: unknown) => mockSetPlayerButtons(buttons),
    setError: (error: unknown) => mockSetError(error),
  },
}));
jest.mock("@/services/jellyfin/streaming", () => ({
  artworkUrl: () => "",
}));
jest.mock("@/services/openSubsonic/auth", () => ({
  subsonicAuthQuery: () => "",
}));
jest.mock("@/services/carAuto/connection", () => ({
  isCarConnected: () => mockCarConnected,
  subscribeCarConnection: (listener: (connected: boolean) => void) => {
    mockCarListener = listener;
  },
}));
jest.mock("@/hooks/player/playbackSnapshot", () => ({
  getPlaybackSnapshot: () => mockSnapshot,
  subscribePlaybackProgress: (cb: () => void) => mockSubscribeProgress(cb),
  subscribePlaybackState: jest.fn(),
}));
jest.mock("@/services/network", () => ({
  getIsEffectivelyOnline: () => mockOnline,
  subscribeEffectiveOnline: (listener: () => void) => {
    mockOnlineListener = listener;
  },
}));
jest.mock("@/services/player", () => ({
  getCurrentFavorite: () => null,
  getPlaybackRateFor: () => 1,
  subscribeCurrentFavorite: jest.fn(),
}));
jest.mock("@/stores/auth", () => ({
  useAuthBase: {
    getState: () => ({ isAuthenticated: true }),
    subscribe: jest.fn(),
  },
}));
jest.mock("@/stores/carAuto", () => ({
  carAutoSettings: () => ({
    playerButtons: { favorite: true, shuffle: true, repeat: true, radio: true },
  }),
  useCarAutoBase: { subscribe: jest.fn() },
}));
jest.mock("@/stores/offline", () => ({
  __esModule: true,
  default: {
    getState: () => ({
      downloadedTracks: mockDownloaded,
      artworkCache: mockArtworkCache,
      artworkAliases: {},
      downloadedCollections: {},
      isTrackDownloaded: (id: string) => id in mockDownloaded,
      getDownloadedTracksCount: () => Object.keys(mockDownloaded).length,
    }),
    subscribe: (listener: (state: object, prev: object) => void) => {
      mockOfflineListener = listener;
    },
  },
}));
jest.mock("@/stores/queue", () => ({
  __esModule: true,
  default: {
    getState: () => mockQueueState,
    subscribe: (listener: (state: object, prev: object) => void) => {
      mockQueueListener = listener;
    },
  },
}));
jest.mock("@/services/carAuto/nodes", () => ({
  t: (key: string, options?: object) => mockT(key, options),
}));

type NowPlayingModule = typeof import("@/services/carAuto/nowPlaying");
let nowPlaying: NowPlayingModule;

const setQueue = (length: number, currentIndex: number) => {
  const queue = Array.from({ length }, (_, i) => ({ id: `t${i}` }));
  mockQueueState = {
    queue,
    currentIndex,
    shuffle: false,
    repeatMode: "off",
    getCurrent: () => queue[currentIndex] ?? null,
  };
};

beforeEach(() => {
  jest.resetModules();
  mockSetQueue.mockReset();
  mockSetNowPlaying.mockReset();
  mockSetPlaybackState.mockReset();
  mockSetError.mockReset();
  mockSetPlayerButtons.mockReset();
  mockStopProgress.mockReset();
  mockSubscribeProgress.mockClear();
  mockCarConnected = false;
  mockOnline = true;
  mockOnlineListener = undefined;
  mockCarListener = undefined;
  mockQueueListener = undefined;
  mockOfflineListener = undefined;
  mockDownloaded = {};
  mockArtworkCache = {};
  mockSnapshot = { playing: true, buffering: false, currentTime: 0 };
  nowPlaying = require("@/services/carAuto/nowPlaying");
});

describe("queue window", () => {
  it("keeps one played track above the current one and 50 after it", () => {
    setQueue(500, 200);
    nowPlaying.pushQueue();

    const payload = mockSetQueue.mock.calls[0][0];
    expect(payload.offset).toBe(199);
    expect(payload.currentIndex).toBe(1);
    expect(payload.tracks).toHaveLength(52);
    expect(payload.tracks[1].id).toBe("t200");
  });

  it("moves the window with every track change", () => {
    setQueue(500, 200);
    nowPlaying.pushQueue();
    setQueue(500, 201);
    nowPlaying.pushQueue();

    expect(mockSetQueue).toHaveBeenCalledTimes(2);
    expect(mockSetQueue.mock.calls[1][0]).toMatchObject({
      offset: 200,
      currentIndex: 1,
    });
  });

  it("starts at the first track when nothing has played", () => {
    setQueue(20, 0);
    nowPlaying.pushQueue();

    const payload = mockSetQueue.mock.calls[0][0];
    expect(payload.offset).toBe(0);
    expect(payload.currentIndex).toBe(0);
    expect(payload.tracks).toHaveLength(20);
  });

  it("titles the queue with the current position", () => {
    setQueue(240, 36);
    nowPlaying.pushQueue();

    expect(mockSetQueue.mock.calls[0][0].title).toBe(
      'queueTitle {"position":37,"total":240}',
    );
  });

  it("leaves the queue untitled while no track is current", () => {
    setQueue(30, 0);
    mockQueueState.currentIndex = null;
    nowPlaying.pushQueue();

    expect(mockSetQueue.mock.calls[0][0].title).toBeUndefined();
  });

  it("leaves a single-track queue untitled", () => {
    setQueue(1, 0);
    nowPlaying.pushQueue();

    expect(mockSetQueue.mock.calls[0][0].title).toBeUndefined();
  });

  it("re-sends when the queue grows past the window", () => {
    setQueue(500, 200);
    nowPlaying.pushQueue();
    nowPlaying.pushQueue();
    expect(mockSetQueue).toHaveBeenCalledTimes(1);

    setQueue(501, 200);
    nowPlaying.pushQueue();

    expect(mockSetQueue).toHaveBeenCalledTimes(2);
  });
});

describe("radio", () => {
  it("shows the song a station announces, on its queue row too", () => {
    const station = { id: "r", title: "91.3 WYEP", isRadio: true };
    mockQueueState = {
      queue: [station],
      currentIndex: 0,
      shuffle: false,
      repeatMode: "off",
      getCurrent: () => station,
    };
    nowPlaying.startPlaybackMirror();
    mockSetNowPlaying.mockClear();
    mockSetQueue.mockClear();

    const store = require("@/stores/radioNowPlaying").default;
    store
      .getState()
      .setSong({ stationId: "r", title: "Hound", artist: "Julien Baker" });

    const song = {
      id: "r",
      title: "Hound",
      artist: "Julien Baker",
      album: "91.3 WYEP",
    };
    expect(mockSetNowPlaying.mock.lastCall?.[0]).toMatchObject(song);
    expect(mockSetQueue.mock.lastCall?.[0].tracks[0]).toMatchObject(song);
  });
});

describe("downloads", () => {
  it("re-sends the queue when a track in the window finishes downloading", () => {
    setQueue(500, 200);
    nowPlaying.startPlaybackMirror();
    mockSetQueue.mockClear();
    const before = { downloadedTracks: mockDownloaded };

    mockDownloaded = { t201: true };
    mockOfflineListener?.({ downloadedTracks: mockDownloaded }, before);

    expect(mockSetQueue).toHaveBeenCalledTimes(1);
    expect(mockSetQueue.mock.calls[0][0].tracks[2].downloaded).toBe(true);
  });

  it("leaves the queue alone when the download is outside the window", () => {
    setQueue(500, 200);
    nowPlaying.startPlaybackMirror();
    mockSetQueue.mockClear();
    const before = { downloadedTracks: mockDownloaded };

    mockDownloaded = { t400: true };
    mockOfflineListener?.({ downloadedTracks: mockDownloaded }, before);

    expect(mockSetQueue).not.toHaveBeenCalled();
  });
});

describe("artwork", () => {
  const track = {
    id: "t1",
    url: "http://192.168.1.2:4533/rest/stream?id=t1",
    coverArt: "mf-1",
    artwork: "http://192.168.1.2:4533/rest/getCoverArt?id=mf-1",
  };
  const showTrack = () => {
    mockQueueState = {
      queue: [track],
      currentIndex: 0,
      shuffle: false,
      repeatMode: "off",
      getCurrent: () => track,
    };
  };

  it("hands the car the server cover when none is cached", () => {
    expect(nowPlaying.trackToNowPlaying(track).artworkUrl).toBe(track.artwork);
  });

  it("keeps a cached cover file while the server is reachable", () => {
    mockArtworkCache = { "mf-1": "file:///covers/mf-1.jpg" };

    expect(nowPlaying.trackToNowPlaying(track).artworkUrl).toBe(
      "file:///covers/mf-1.jpg",
    );
  });

  it("hands the car the cached cover file while the server is unreachable", () => {
    showTrack();
    mockOnline = false;
    mockArtworkCache = { "mf-1": "file:///covers/mf-1.jpg" };

    expect(nowPlaying.trackToNowPlaying(track).artworkUrl).toBe(
      "file:///covers/mf-1.jpg",
    );
    nowPlaying.pushQueue();
    expect(mockSetQueue.mock.calls[0][0].tracks[0].artworkUrl).toBe(
      "file:///covers/mf-1.jpg",
    );
  });

  it("never swaps a cached cover for the server's when the server comes and goes", () => {
    showTrack();
    mockArtworkCache = { "mf-1": "file:///covers/mf-1.jpg" };
    nowPlaying.startPlaybackMirror();
    nowPlaying.pushQueue();

    mockOnline = false;
    mockOnlineListener?.();
    mockOnline = true;
    mockOnlineListener?.();

    const sent = [
      ...mockSetNowPlaying.mock.calls.map(([np]) => np.artworkUrl),
      ...mockSetQueue.mock.calls.map(([q]) => q.tracks[0].artworkUrl),
    ];
    expect(sent.length).toBeGreaterThan(0);
    expect(new Set(sent)).toEqual(new Set(["file:///covers/mf-1.jpg"]));
  });

  it("re-sends a cover that finished caching while the server is unreachable", () => {
    showTrack();
    mockOnline = false;
    nowPlaying.startPlaybackMirror();
    mockSetNowPlaying.mockClear();
    const before = { downloadedTracks: mockDownloaded, artworkCache: {} };

    mockArtworkCache = { "mf-1": "file:///covers/mf-1.jpg" };
    mockOfflineListener?.(
      { downloadedTracks: mockDownloaded, artworkCache: mockArtworkCache },
      before,
    );

    expect(mockSetNowPlaying).toHaveBeenLastCalledWith(
      expect.objectContaining({ artworkUrl: "file:///covers/mf-1.jpg" }),
    );
  });

  it("ignores covers caching while the server is reachable", () => {
    showTrack();
    nowPlaying.startPlaybackMirror();
    mockSetNowPlaying.mockClear();
    mockSetQueue.mockClear();

    mockOfflineListener?.(
      { downloadedTracks: mockDownloaded, artworkCache: { "mf-1": "x" } },
      { downloadedTracks: mockDownloaded, artworkCache: {} },
    );

    expect(mockSetNowPlaying).not.toHaveBeenCalled();
    expect(mockSetQueue).not.toHaveBeenCalled();
  });
});

describe("playback state", () => {
  it("doesn't re-send while the position follows its extrapolation", () => {
    jest.useFakeTimers();
    setQueue(1, 0);
    nowPlaying.pushPlaybackState(true);
    jest.advanceTimersByTime(1000);
    mockSnapshot = { ...mockSnapshot, currentTime: 1 };
    nowPlaying.pushPlaybackState();

    expect(mockSetPlaybackState).toHaveBeenCalledTimes(1);
    jest.useRealTimers();
  });

  it("re-sends after a seek", () => {
    jest.useFakeTimers();
    setQueue(1, 0);
    nowPlaying.pushPlaybackState(true);
    jest.advanceTimersByTime(1000);
    mockSnapshot = { ...mockSnapshot, currentTime: 90 };
    nowPlaying.pushPlaybackState();

    expect(mockSetPlaybackState).toHaveBeenCalledTimes(2);
    expect(mockSetPlaybackState.mock.calls[1][0].positionMs).toBe(90000);
    jest.useRealTimers();
  });
});

describe("mirror subscriptions", () => {
  it("re-evaluates the error when the queue gains or loses its track", () => {
    mockOnline = false;
    setQueue(0, 0);
    nowPlaying.startPlaybackMirror();
    expect(mockSetError).toHaveBeenLastCalledWith(
      expect.objectContaining({ code: "network" }),
    );
    const empty = mockQueueState;

    setQueue(3, 0);
    mockQueueListener?.(mockQueueState, empty);

    expect(mockSetError).toHaveBeenLastCalledWith(null);
  });

  it("follows playback progress only while a car is connected", () => {
    setQueue(3, 0);
    nowPlaying.startPlaybackMirror();
    expect(mockSubscribeProgress).not.toHaveBeenCalled();

    mockCarListener?.(true);
    mockCarListener?.(true);
    expect(mockSubscribeProgress).toHaveBeenCalledTimes(1);

    mockCarListener?.(false);
    expect(mockStopProgress).toHaveBeenCalledTimes(1);
  });
});

describe("player buttons", () => {
  it("leaves shuffle, repeat, favorite and radio out for a live stream", () => {
    const station = { id: "st1", isRadio: true };
    mockQueueState = {
      queue: [station],
      currentIndex: 0,
      shuffle: false,
      repeatMode: "off",
      getCurrent: () => station,
    };

    nowPlaying.pushButtons(true);

    expect(mockSetPlayerButtons).toHaveBeenCalledWith(
      expect.objectContaining({
        favorite: null,
        shuffle: false,
        repeat: false,
        radio: false,
      }),
    );
  });
});
