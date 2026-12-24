// Bluetooth auto-play (issue #219): native hands JS a `resume` once a chosen
// device's media route is up; JS restores playback, verifies it really started,
// and, if asked to, overrides a car radio's reflex "pause" without ever
// overriding the user's own.

let mockNow = 1_000_000;
let mockPlaying: boolean[] = [];
let mockStillPlaying = false;
let mockRemote: object | null = null;
let mockAuthenticated = true;
let mockScope = "server-1";
let mockCurrent: object | null = { id: "t1" };
let mockConfig: { devices: Record<string, unknown> } = { devices: {} };
let mockPauseOrigin: { packageName: string; ageMs: number } | null = null;
let mockResumeListener: ((request: unknown) => void) | null = null;
let mockDisconnectListener: ((address: string) => void) | null = null;
let mockFinished: (address: string) => void = () => {};
let mockSnapshotPlaying = false;
let mockStateListener: (() => void) | null = null;
const mockDismissPrompts = jest.fn();

const mockPlay = jest.fn();
const mockPause = jest.fn();
const mockPlayTracks = jest.fn(
  (tracks: unknown[], _index: number, _options?: unknown) => tracks.length > 0,
);
const mockGetPlaylist = jest.fn();
const mockGetRandomSongs = jest.fn();

jest.mock("expo-application", () => ({ applicationId: "com.jmercier.wavio" }));
jest.mock("@/config/i18n", () => ({
  __esModule: true,
  default: { on: jest.fn(), t: (key: string) => key },
}));
jest.mock("@/services/backgroundTimer", () => ({
  backgroundSleep: (ms: number) => {
    mockNow += ms;
    return Promise.resolve();
  },
}));
jest.mock("@/services/bluetoothResume/bridge", () => ({
  BluetoothResumeBridge: {
    available: true,
    notifyReady: jest.fn(),
    onResume: (listener: (request: unknown) => void) => {
      mockResumeListener = listener;
    },
    onDisconnected: (listener: (address: string) => void) => {
      mockDisconnectListener = listener;
    },
    resumeFinished: (address: string) => mockFinished(address),
    dismissPrompts: () => mockDismissPrompts(),
    getLastPauseOrigin: () => mockPauseOrigin,
  },
}));
jest.mock("@/hooks/player/playbackSnapshot", () => ({
  getPlaybackSnapshot: () => ({ playing: mockSnapshotPlaying }),
  subscribePlaybackState: (listener: () => void) => {
    mockStateListener = listener;
  },
}));
jest.mock("@/services/player", () => ({
  configurePlayback: () => Promise.resolve(),
  isPlaying: () =>
    mockPlaying.length > 0
      ? (mockPlaying.shift() as boolean)
      : mockStillPlaying,
  play: () => mockPlay(),
  pause: () => mockPause(),
  playTracks: (tracks: unknown[], index: number, options?: unknown) =>
    mockPlayTracks(tracks, index, options),
}));
jest.mock("@/services/startupHydration", () => ({
  applyStartupLocale: jest.fn(),
  hydratePlaybackStores: () => Promise.resolve(),
}));
jest.mock("@/services/playback/remoteTarget", () => ({
  activeRemoteTarget: () => mockRemote,
}));
jest.mock("@/services/backend/playlists", () => ({
  getPlaylist: (id: string) => mockGetPlaylist(id),
}));
jest.mock("@/services/backend/lists", () => ({
  getRandomSongs: (params: unknown) => mockGetRandomSongs(params),
}));
jest.mock("@/stores/auth", () => ({
  currentAuthScope: () => mockScope,
  useAuthBase: { getState: () => ({ isAuthenticated: mockAuthenticated }) },
}));
jest.mock("@/stores/queue", () => ({
  __esModule: true,
  default: { getState: () => ({ getCurrent: () => mockCurrent }) },
}));
jest.mock("@/stores/bluetoothResume", () => ({
  readBluetoothResumeConfig: () => ({ enabled: true, ...mockConfig }),
  writeBluetoothResumeConfig: jest.fn(),
}));
jest.mock("@/utils/childToTrack", () => ({
  childToTrack: (child: { id: string }) => ({ id: child.id }),
}));

import { startBluetoothResume } from "@/services/bluetoothResume/session";

const ADDRESS = "AA:BB:CC:DD:EE:FF";

const device = (overrides: Record<string, unknown> = {}) => ({
  name: "Car",
  enabled: true,
  action: "queue",
  target: null,
  delaySec: 0,
  volumePct: null,
  insist: false,
  ...overrides,
});

function resume(test = false): Promise<void> {
  return new Promise((resolve) => {
    mockFinished = (address) => {
      expect(address).toBe(ADDRESS);
      resolve();
    };
    mockResumeListener?.({ address: ADDRESS, name: "Car", test });
  });
}

beforeAll(() => {
  jest.spyOn(Date, "now").mockImplementation(() => mockNow);
  startBluetoothResume();
});

beforeEach(() => {
  jest.clearAllMocks();
  mockPlaying = [];
  mockStillPlaying = false;
  mockRemote = null;
  mockAuthenticated = true;
  mockScope = "server-1";
  mockCurrent = { id: "t1" };
  mockConfig = { devices: { [ADDRESS]: device() } };
  mockPauseOrigin = null;
});

describe("resume", () => {
  it("resumes the saved queue and reports back", async () => {
    mockPlaying = [false, true];
    await resume();
    expect(mockPlay).toHaveBeenCalledTimes(1);
    expect(mockPlayTracks).not.toHaveBeenCalled();
  });

  it("leaves playback alone when something is already playing", async () => {
    mockPlaying = [true];
    await resume();
    expect(mockPlay).not.toHaveBeenCalled();
  });

  it("still runs a test while something is playing", async () => {
    mockStillPlaying = true;
    await resume(true);
    expect(mockPlay).toHaveBeenCalled();
  });

  it("never pulls a remote output back onto the phone", async () => {
    mockRemote = {};
    await resume();
    expect(mockPlay).not.toHaveBeenCalled();
  });

  it("does nothing when signed out", async () => {
    mockAuthenticated = false;
    await resume();
    expect(mockPlay).not.toHaveBeenCalled();
  });

  it("presses play again when playback doesn't start, up to three tries", async () => {
    mockStillPlaying = false;
    await resume();
    // The first play starts the queue; two retries follow.
    expect(mockPlay).toHaveBeenCalledTimes(3);
  });

  it("plays a random mix when there is no saved queue", async () => {
    mockCurrent = null;
    mockStillPlaying = true;
    mockPlaying = [false];
    mockGetRandomSongs.mockResolvedValue({
      songs: { song: [{ id: "r1" }, { id: "r2" }] },
    });
    await resume();
    expect(mockPlayTracks).toHaveBeenCalledWith(
      [{ id: "r1" }, { id: "r2" }],
      0,
      undefined,
    );
  });

  it("plays the chosen playlist on the server it belongs to", async () => {
    mockConfig = {
      devices: {
        [ADDRESS]: device({
          action: "playlist",
          target: { id: "p1", label: "Drive", scope: "server-1" },
        }),
      },
    };
    mockPlaying = [false];
    mockStillPlaying = true;
    mockGetPlaylist.mockResolvedValue({ playlist: { entry: [{ id: "s1" }] } });
    await resume();
    expect(mockGetPlaylist).toHaveBeenCalledWith("p1");
    expect(mockPlayTracks).toHaveBeenCalledWith([{ id: "s1" }], 0, {
      source: { type: "playlist", name: "Drive", id: "p1" },
    });
    expect(mockPlay).not.toHaveBeenCalled();
  });

  it("resumes the queue instead when the playlist is from another server", async () => {
    mockConfig = {
      devices: {
        [ADDRESS]: device({
          action: "playlist",
          target: { id: "p1", label: "Drive", scope: "server-2" },
        }),
      },
    };
    mockPlaying = [false, true];
    await resume();
    expect(mockGetPlaylist).not.toHaveBeenCalled();
    expect(mockPlay).toHaveBeenCalledTimes(1);
  });

  it("resumes the queue when the playlist can't be fetched", async () => {
    mockConfig = {
      devices: {
        [ADDRESS]: device({
          action: "playlist",
          target: { id: "p1", label: "Drive", scope: "server-1" },
        }),
      },
    };
    mockGetPlaylist.mockRejectedValue(new Error("offline"));
    mockPlaying = [false, true];
    await resume();
    expect(mockGetPlaylist).toHaveBeenCalledTimes(3);
    expect(mockPlay).toHaveBeenCalledTimes(1);
  });

  it("starts the chosen radio station", async () => {
    mockConfig = {
      devices: {
        [ADDRESS]: device({
          action: "radio",
          target: {
            id: "st1",
            label: "FIP",
            streamUrl: "https://example.com/fip",
            source: "radioBrowser",
          },
        }),
      },
    };
    mockPlaying = [false];
    mockStillPlaying = true;
    await resume();
    expect(mockPlayTracks).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          id: "st1",
          isRadio: true,
          streamUrl: "https://example.com/fip",
        }),
      ],
      0,
      undefined,
    );
  });
});

describe("insist", () => {
  beforeEach(() => {
    mockConfig = { devices: { [ADDRESS]: device({ insist: true }) } };
  });

  it("restarts playback the car paused, at most twice", async () => {
    // Verified playing, then paused from then on.
    mockPlaying = [false, true];
    mockStillPlaying = false;
    // Each check sees a pause made "just now" by the Bluetooth stack.
    mockPauseOrigin = { packageName: "com.android.bluetooth", ageMs: 0 };
    await resume();
    // One play to start the queue, two insists.
    expect(mockPlay).toHaveBeenCalledTimes(3);
  });

  it("never overrides the system media controls", async () => {
    mockPlaying = [false, true];
    mockStillPlaying = false;
    mockPauseOrigin = { packageName: "com.android.systemui", ageMs: 0 };
    await resume();
    expect(mockPlay).toHaveBeenCalledTimes(1);
  });

  it("never overrides the app's own controls", async () => {
    mockPlaying = [false, true];
    mockStillPlaying = false;
    mockPauseOrigin = { packageName: "com.jmercier.wavio", ageMs: 0 };
    await resume();
    expect(mockPlay).toHaveBeenCalledTimes(1);
  });

  it("ignores a pause that predates playback starting", async () => {
    mockPlaying = [false, true];
    mockStillPlaying = false;
    mockPauseOrigin = { packageName: "com.android.bluetooth", ageMs: 60_000 };
    await resume();
    expect(mockPlay).toHaveBeenCalledTimes(1);
  });

  it("is off unless the device asks for it", async () => {
    mockConfig = { devices: { [ADDRESS]: device({ insist: false }) } };
    mockPlaying = [false, true];
    mockStillPlaying = false;
    mockPauseOrigin = { packageName: "com.android.bluetooth", ageMs: 0 };
    await resume();
    expect(mockPlay).toHaveBeenCalledTimes(1);
  });
});

describe("tap-to-play prompt", () => {
  const setPlaying = (playing: boolean) => {
    mockSnapshotPlaying = playing;
    mockStateListener?.();
  };

  it("is dismissed when playback starts some other way", () => {
    setPlaying(false);
    setPlaying(true);
    expect(mockDismissPrompts).toHaveBeenCalledTimes(1);
  });

  it("is left alone by state changes while already playing", () => {
    setPlaying(true);
    setPlaying(true);
    setPlaying(false);
    expect(mockDismissPrompts).not.toHaveBeenCalled();
  });
});

describe("disconnect", () => {
  const disconnect = async () => {
    mockDisconnectListener?.(ADDRESS);
    // Lets the settle sleep and the pause decision run.
    await new Promise((resolve) => setImmediate(resolve));
  };

  it("saves the position once ExoPlayer has paused", async () => {
    mockStillPlaying = false;
    await disconnect();
    expect(mockPause).toHaveBeenCalledTimes(1);
  });

  it("leaves playback alone if it is still going elsewhere", async () => {
    mockStillPlaying = true;
    await disconnect();
    expect(mockPause).not.toHaveBeenCalled();
  });

  it("leaves a remote output alone", async () => {
    mockRemote = {};
    await disconnect();
    expect(mockPause).not.toHaveBeenCalled();
  });
});
