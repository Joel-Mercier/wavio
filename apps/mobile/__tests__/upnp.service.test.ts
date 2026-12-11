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
    getAuthScope: () => "scope",
  };
});

type NativeState = {
  playbackState: string;
  transportStatus?: string;
  positionMs: number;
  durationMs: number;
  trackUri?: string;
  generation?: number;
  at?: number;
};
type LoadResult = {
  ok: boolean;
  reason?: string | null;
  generation: number;
  trackUri: string;
};

let mockStateListener: ((state: NativeState) => void) | null = null;
let mockLostListener: ((event: { deviceId: string }) => void) | null = null;
// Registered once, the first time discovery runs.
let mockDeviceListener: ((device: unknown) => void) | null = null;
// The native side stamps every report with the generation of the load whose
// track the renderer held; the stub echoes back whatever the last load asked for.
const lastLoadGeneration = () => {
  const call = mockNative.load.mock.calls.at(-1) as unknown[] | undefined;
  return (call?.[4] as number | undefined) ?? 0;
};
const loadOk = async (...args: unknown[]): Promise<LoadResult> => ({
  ok: true,
  generation: args[4] as number,
  trackUri: args[0] as string,
});
const mockNative = {
  search: jest.fn(async (): Promise<unknown[]> => []),
  connect: jest.fn(async () => true),
  load: jest.fn(loadOk),
  play: jest.fn(async () => true),
  pause: jest.fn(async () => ({ ok: true, stoppedInstead: false })),
  seek: jest.fn(async () => true),
  pollNow: jest.fn(async () => undefined),
  setVolume: jest.fn(async () => true),
  getVolume: jest.fn(async () => 30),
  groupState: jest.fn(async (): Promise<unknown> => null),
  addToGroup: jest.fn(async () => true),
  removeFromGroup: jest.fn(async () => true),
  setDeviceVolume: jest.fn(async () => true),
  disconnect: jest.fn(async () => true),
  startListening: jest.fn(async () => true),
  stopListening: jest.fn(async () => undefined),
  describe: jest.fn(async () => null as unknown),
  probe: jest.fn(async () => null as unknown),
  addListener: jest.fn((event: string, cb: unknown) => {
    if (event === "state") mockStateListener = cb as typeof mockStateListener;
    if (event === "lost") mockLostListener = cb as typeof mockLostListener;
    if (event === "device")
      mockDeviceListener = cb as typeof mockDeviceListener;
    return {
      remove: () => {
        if (event === "state") mockStateListener = null;
        if (event === "lost") mockLostListener = null;
      },
    };
  }),
};
// A getter, not `default: mockNative`: jest hoists this factory above the
// imports, so a direct reference would capture the binding before it exists.
jest.mock("@/modules/upnp-cast", () => ({
  __esModule: true,
  get default() {
    return mockNative;
  },
  isUpnpAvailable: () => true,
}));

let mockStreamOrigin = "http://server";
jest.mock("@/services/backend/streaming", () => ({
  streamUrl: (id: string) =>
    jest
      .requireActual("@/services/local/keys")
      .parseLocalPodcastEpisodeId(id) ??
    `${mockStreamOrigin}/rest/stream?id=${id}&u=x&t=y&s=z`,
}));

// A relay fallback, as services/castRelay.ts keeps it: once a direct load has
// failed and the phone took over, every load after it is relayed.
const mockRelay = {
  canFallBack: false,
  active: false,
  canOpen: true,
  always: false,
};
const changeRelayPreference = (always: boolean) => {
  mockRelay.always = always;
  (
    jest.requireMock("@/services/castRelay") as {
      __firePreferences: () => void;
    }
  ).__firePreferences();
};
const mockRelayUrl = (id: string) => `http://192.168.1.80:41000/tok/${id}.flac`;
const mockRelayUnreached = { value: false };
jest.mock("@/services/castRelay", () => {
  const { castContentUrl } = jest.requireActual(
    "@/services/playback/castContentUrl",
  );
  const { castMime } = jest.requireActual("@/services/playback/castMime");
  const preferenceListeners: (() => void)[] = [];
  return {
    isCastRelayAvailable: () => false,
    endCastRelaySession: jest.fn(),
    resumeCastRelay: jest.fn(async () => {}),
    relayNeverReached: () => mockRelayUnreached.value,
    redactRelayUrl: (url: string) => url.split("?")[0],
    fallBackToRelay: jest.fn(() => {
      if (!mockRelay.canFallBack || mockRelay.active) return null;
      mockRelay.active = true;
      return "fb";
    }),
    forgetRelayFallback: jest.fn(() => {
      mockRelay.active = false;
    }),
    isRelayUrl: (url?: string) => !!url?.includes("/tok/"),
    subscribeRelayPreferences: (listener: () => void) => {
      preferenceListeners.push(listener);
      return () => {};
    },
    __firePreferences: () => {
      for (const listener of preferenceListeners) listener();
    },
    // Otherwise no relay in these suites: what the receiver is handed is the
    // direct URL, and a track only on this phone has nothing to hand over.
    resolveCastMedia: jest.fn((track: { artwork?: string; id: string }) => {
      const url = castContentUrl(track);
      if (!url || url.startsWith("file://")) return null;
      const fallbackKey = mockRelay.active ? "fb" : null;
      if ((mockRelay.active || mockRelay.always) && mockRelay.canOpen) {
        return {
          url: mockRelayUrl(track.id),
          mime: castMime(track, url),
          relayed: true,
          fallbackKey,
        };
      }
      return {
        url,
        mime: castMime(track, url),
        artworkUrl: track.artwork?.startsWith("http")
          ? track.artwork
          : undefined,
        relayed: false,
        fallbackKey,
      };
    }),
  };
});

jest.mock("@/services/errorReporting", () => ({ reportError: jest.fn() }));
jest.mock("@/services/audiobookPlayback", () => ({
  isAudiobookTrack: (track: { source?: string } | null) =>
    track?.source === "audiobook",
  ensureAudiobookSession: async () => {},
  audiobookRemoteUrl: () => undefined,
  getAudiobookResumePosition: () => null,
}));

jest.mock("@/stores/offline", () => ({
  __esModule: true,
  default: { getState: () => ({ getDownloadedTrack: () => undefined }) },
}));

const mockRaiseNotice = jest.fn();
jest.mock("@/stores/playbackNotice", () => ({
  __esModule: true,
  default: { getState: () => ({ raise: mockRaiseNotice }) },
}));

const localPlayer = { playing: true };
const mockTakeOverFromRemote = jest.fn();
const mockAdoptRemotePlay = jest.fn();
const mockHandOverPlayback = jest.fn();
jest.mock("@/services/player", () => {
  const player = {
    adoptRemotePlayInProgress: (position: number) =>
      mockAdoptRemotePlay(position),
    getCurrentTime: () => 0,
    isPlaying: () => localPlayer.playing,
    pause: jest.fn(),
    takeOverFromRemote: (...args: unknown[]) => mockTakeOverFromRemote(...args),
    handOverPlayback: async () => {
      const handOver = mockHandOverPlayback();
      if (handOver) return handOver;
      const position = player.getCurrentTime();
      const playing = player.isPlaying();
      player.pause();
      return { position, playing, fromRemote: false };
    },
  };
  return player;
});

jest.mock("@/stores/auth", () => ({
  useAuthBase: { getState: () => ({ serverType: "navidrome" }) },
  currentAuthScope: () => "scope",
  registerLogoutHandler: jest.fn(),
}));

const mockJukebox = { active: false };
jest.mock("@/stores/jukebox", () => ({
  __esModule: true,
  default: { getState: () => mockJukebox },
}));

const mockCapabilities = { remoteStreamableUrl: true };
jest.mock("@/services/backend/capabilities", () => ({
  sessionCapabilities: () => mockCapabilities,
}));

const mockStreamingFormat = { value: "raw" as string };
const mockCellularStreamingFormat = { value: "same" as string };
jest.mock("@/stores/app", () => ({
  useAppBase: {
    getState: () => ({
      streamingFormat: mockStreamingFormat.value,
      cellularStreamingFormat: mockCellularStreamingFormat.value,
    }),
  },
}));

// Stand-in for the real resolver (covered in network.test.ts): "same" and Wi-Fi
// fall through to the Wi-Fi format, cellular takes the cellular pick.
const netState = { isCellular: false, type: "wifi" };
const mockConnectionListeners = new Set<(type: string) => void>();
jest.mock("@/services/network", () => ({
  getEffectiveStreamingFormat: (format: string, cellularFormat: string) =>
    netState.isCellular && cellularFormat !== "same" ? cellularFormat : format,
  getConnectionType: () => netState.type,
  subscribeConnectionType: (cb: (type: string) => void) => {
    mockConnectionListeners.add(cb);
    return () => mockConnectionListeners.delete(cb);
  },
}));

type Track = {
  id: string;
  duration?: number;
  suffix?: string;
  title?: string;
  [key: string]: unknown;
};
const mockQueueSubscribers = new Set<(state: typeof mockQueueState) => void>();
const mockQueueState = {
  queue: [] as Track[],
  currentIndex: 0 as number | null,
  repeatMode: "off" as "off" | "all" | "one",
  removePlayed: false,
  getCurrent(): Track | null {
    return this.currentIndex == null
      ? null
      : (this.queue[this.currentIndex] ?? null);
  },
  next: jest.fn(),
  previous: jest.fn(),
};
// Moves the queue the way the real store does: the index changes and every
// subscriber hears about it synchronously.
const moveQueueTo = (index: number) => {
  mockQueueState.currentIndex = index;
  for (const cb of mockQueueSubscribers) cb(mockQueueState);
};
jest.mock("@/stores/queue", () => ({
  __esModule: true,
  default: {
    getState: () => mockQueueState,
    subscribe: jest.fn((cb: (state: typeof mockQueueState) => void) => {
      mockQueueSubscribers.add(cb);
      return () => mockQueueSubscribers.delete(cb);
    }),
  },
}));

import { localTrackId } from "@/services/local/keys";
import {
  activeRemoteTarget,
  subscribeRemoteChange,
} from "@/services/playback/remoteTarget";
import {
  castMime,
  initUpnpOnLaunch,
  reattach,
  takeOverLocally,
  upnpAddToGroup,
  upnpCommitDeviceVolume,
  upnpCommitVolume,
  upnpConnect,
  upnpDisconnect,
  upnpRefreshGroup,
  upnpRelease,
  upnpRemoveFromGroup,
  upnpScrubDeviceVolume,
  upnpScrubVolume,
  upnpStartDiscovery,
  upnpStopDiscovery,
} from "@/services/upnp";
import { useUpnpBase } from "@/stores/upnp";

const device = {
  id: "uuid-1",
  name: "Kitchen",
  address: "192.168.1.50",
  location: "http://192.168.1.50:1400/xml/device_description.xml",
  isTV: false,
};

const push = (
  playbackState: string,
  positionSec: number,
  durationSec: number,
  extra: Partial<NativeState> = {},
) =>
  mockStateListener?.({
    playbackState,
    positionMs: positionSec * 1000,
    durationMs: durationSec * 1000,
    generation: lastLoadGeneration(),
    ...extra,
  });

// Lets the transport command that was just issued resolve, so its optimistic
// state has been confirmed (or undone) before the next assertion.
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

// A 100s track: the end-of-track window is max(5, 10%) = 10s, so anything from
// 90s on counts as having finished.
const TRACK = { id: "t1", duration: 100, suffix: "flac" };

async function connect() {
  mockQueueState.queue = [TRACK, { id: "t2", duration: 100 }];
  mockQueueState.currentIndex = 0;
  mockQueueState.repeatMode = "off";
  await upnpConnect(device);
}

beforeEach(async () => {
  jest.clearAllMocks();
  mockRelay.canFallBack = false;
  mockRelay.active = false;
  mockRelay.canOpen = true;
  mockRelay.always = false;
  // clearAllMocks drops implementations too, so the native stubs are re-armed
  // here rather than only at their declaration.
  mockNative.search.mockResolvedValue([]);
  mockNative.connect.mockResolvedValue(true);
  mockNative.load.mockImplementation(loadOk);
  mockNative.play.mockResolvedValue(true);
  mockNative.pause.mockResolvedValue({ ok: true, stoppedInstead: false });
  mockNative.seek.mockResolvedValue(true);
  mockNative.pollNow.mockResolvedValue(undefined);
  mockNative.setVolume.mockResolvedValue(true);
  mockNative.getVolume.mockResolvedValue(30);
  mockNative.groupState.mockResolvedValue(null);
  mockNative.addToGroup.mockResolvedValue(true);
  mockNative.removeFromGroup.mockResolvedValue(true);
  mockNative.setDeviceVolume.mockResolvedValue(true);
  mockNative.disconnect.mockResolvedValue(true);
  mockNative.describe.mockResolvedValue(null);
  mockNative.probe.mockResolvedValue(null);
  mockNative.addListener.mockImplementation((event: string, cb: unknown) => {
    if (event === "state") mockStateListener = cb as typeof mockStateListener;
    if (event === "lost") mockLostListener = cb as typeof mockLostListener;
    if (event === "device")
      mockDeviceListener = cb as typeof mockDeviceListener;
    return {
      remove: () => {
        if (event === "state") mockStateListener = null;
        if (event === "lost") mockLostListener = null;
      },
    };
  });
  mockStateListener = null;
  mockLostListener = null;
  mockQueueSubscribers.clear();
  mockStreamingFormat.value = "raw";
  localPlayer.playing = true;
  mockJukebox.active = false;
  mockCapabilities.remoteStreamableUrl = true;
  netState.type = "wifi";
  mockConnectionListeners.clear();
  useUpnpBase.getState().__reset();
});

afterEach(async () => {
  if (useUpnpBase.getState().connected) await upnpDisconnect();
  // A prompt raised but never answered would otherwise leak its probe into
  // the next test.
  await upnpRelease();
});

describe("upnp session", () => {
  it("remembers the renderer and the track it was given", async () => {
    await connect();
    const session = useUpnpBase.getState().session;
    expect(session).toMatchObject({
      deviceId: "uuid-1",
      deviceName: "Kitchen",
      location: device.location,
      trackId: "t1",
    });
    expect(session?.trackUrl).toContain("/rest/stream?id=t1");
  });

  it("forgets the session on disconnect", async () => {
    await connect();
    await upnpDisconnect();
    expect(useUpnpBase.getState().session).toBeNull();
    expect(mockTakeOverFromRemote).toHaveBeenCalled();
  });

  it("release stops the renderer without moving playback to this device", async () => {
    await connect();
    await upnpRelease();
    expect(mockNative.disconnect).toHaveBeenCalled();
    expect(useUpnpBase.getState().connected).toBe(false);
    expect(useUpnpBase.getState().session).toBeNull();
    expect(mockTakeOverFromRemote).not.toHaveBeenCalled();
  });

  it("connects, loads the current track and marks the store connected", async () => {
    await connect();
    expect(mockNative.connect).toHaveBeenCalledWith("uuid-1", null);
    expect(mockNative.load).toHaveBeenCalledTimes(1);
    const [url, info, autoplay, startPositionMs, generation] = mockNative.load
      .mock.calls[0] as unknown as [
      string,
      { mime: string; durationSec?: number },
      boolean,
      number,
      number,
    ];
    expect(url).toContain("/rest/stream?id=t1");
    expect(info.mime).toBe("audio/flac");
    expect(autoplay).toBe(true);
    expect(startPositionMs).toBe(0);
    expect(generation).toBe(1);
    expect(useUpnpBase.getState().connected).toBe(true);
    expect(useUpnpBase.getState().deviceName).toBe("Kitchen");
  });

  it("adopts the renderer's own volume rather than imposing one", async () => {
    mockNative.getVolume.mockResolvedValueOnce(80);
    await connect();
    expect(useUpnpBase.getState().volume).toBeCloseTo(0.8);
  });
});

describe("sonos groups", () => {
  const kitchen = { id: "uuid-1", name: "Kitchen", volume: 30 };
  const bedroom = { id: "uuid-2", name: "Bedroom", volume: 50 };
  const office = { id: "uuid-3", name: "Office" };
  const alone = {
    coordinatorId: "uuid-1",
    members: [kitchen],
    candidates: [{ id: "uuid-2", name: "Bedroom" }, office],
  };
  const withBedroom = {
    coordinatorId: "uuid-1",
    members: [kitchen, bedroom],
    candidates: [office],
  };

  it("reads the group with volumes in the store's 0..1", async () => {
    await connect();
    mockNative.groupState.mockResolvedValueOnce(withBedroom);
    mockNative.getVolume.mockResolvedValueOnce(40);
    await upnpRefreshGroup();
    const group = useUpnpBase.getState().group;
    expect(group?.members.map((m) => m.volume)).toEqual([0.3, 0.5]);
    expect(group?.candidates).toEqual([office]);
    expect(useUpnpBase.getState().volume).toBeCloseTo(0.4);
  });

  it("is empty for a renderer that is not a Sonos", async () => {
    await connect();
    await upnpRefreshGroup();
    expect(useUpnpBase.getState().group).toBeNull();
  });

  it("shows a room joining at once, then what the household says", async () => {
    await connect();
    mockNative.groupState.mockResolvedValueOnce(alone);
    await upnpRefreshGroup();

    let release: (ok: boolean) => void = () => {};
    mockNative.addToGroup.mockImplementationOnce(
      () => new Promise<boolean>((resolve) => (release = resolve)),
    );
    mockNative.groupState.mockResolvedValueOnce(withBedroom);
    const adding = upnpAddToGroup("uuid-2");
    expect(useUpnpBase.getState().group?.members.map((m) => m.id)).toEqual([
      "uuid-1",
      "uuid-2",
    ]);
    expect(useUpnpBase.getState().group?.candidates.map((c) => c.id)).toEqual([
      "uuid-3",
    ]);

    release(true);
    expect(await adding).toBe(true);
    expect(mockNative.addToGroup).toHaveBeenCalledWith("uuid-2");
    expect(useUpnpBase.getState().group?.members[1].volume).toBe(0.5);
  });

  it("puts the group back when a room refuses to join", async () => {
    await connect();
    mockNative.groupState.mockResolvedValueOnce(alone);
    await upnpRefreshGroup();
    mockNative.addToGroup.mockResolvedValueOnce(false);
    mockNative.groupState.mockRejectedValueOnce(new Error("unreachable"));
    expect(await upnpAddToGroup("uuid-2")).toBe(false);
    expect(useUpnpBase.getState().group?.members.map((m) => m.id)).toEqual([
      "uuid-1",
    ]);
  });

  it("takes a room out without touching the music", async () => {
    await connect();
    mockNative.groupState.mockResolvedValueOnce(withBedroom);
    await upnpRefreshGroup();
    mockNative.groupState.mockResolvedValueOnce(alone);
    const loads = mockNative.load.mock.calls.length;
    expect(await upnpRemoveFromGroup("uuid-2")).toBe(true);
    expect(mockNative.removeFromGroup).toHaveBeenCalledWith("uuid-2");
    expect(useUpnpBase.getState().group?.members).toHaveLength(1);
    expect(mockNative.load.mock.calls.length).toBe(loads);
    expect(mockNative.disconnect).not.toHaveBeenCalled();
  });

  it("refuses to change a room it does not know", async () => {
    await connect();
    mockNative.groupState.mockResolvedValueOnce(alone);
    await upnpRefreshGroup();
    expect(await upnpRemoveFromGroup("uuid-9")).toBe(false);
    expect(mockNative.removeFromGroup).not.toHaveBeenCalled();
  });

  it("sets one room's volume and re-reads the group's once it lands", async () => {
    await connect();
    mockNative.groupState.mockResolvedValueOnce(withBedroom);
    await upnpRefreshGroup();
    upnpScrubDeviceVolume("uuid-2", 0.8);
    expect(mockNative.setDeviceVolume).toHaveBeenCalledWith("uuid-2", 80);
    // Mid-drag the store is left alone: a write per frame re-renders the
    // sheet under the gesture.
    expect(useUpnpBase.getState().group?.members[1].volume).toBe(0.5);

    mockNative.getVolume.mockResolvedValueOnce(55);
    await upnpCommitDeviceVolume("uuid-2", 0.8);
    expect(useUpnpBase.getState().group?.members[1].volume).toBe(0.8);
    expect(useUpnpBase.getState().volume).toBeCloseTo(0.55);
  });

  it("sends a drag's volume a few times a second, and the release last", async () => {
    await connect();
    jest.useFakeTimers();
    try {
      upnpScrubVolume(0.1);
      upnpScrubVolume(0.2);
      upnpScrubVolume(0.3);
      expect(mockNative.setVolume).toHaveBeenCalledTimes(1);
      expect(mockNative.setVolume).toHaveBeenLastCalledWith(10);

      jest.advanceTimersByTime(200);
      expect(mockNative.setVolume).toHaveBeenCalledTimes(2);
      expect(mockNative.setVolume).toHaveBeenLastCalledWith(30);

      upnpScrubVolume(0.4);
      const release = upnpCommitVolume(0.45);
      jest.advanceTimersByTime(500);
      await release;
      expect(mockNative.setVolume).toHaveBeenLastCalledWith(45);
      expect(mockNative.setVolume).not.toHaveBeenCalledWith(40);
    } finally {
      jest.useRealTimers();
    }
  });

  it("re-reads every room after the group's volume moved them", async () => {
    await connect();
    mockNative.groupState.mockResolvedValueOnce(withBedroom);
    await upnpRefreshGroup();
    mockNative.groupState.mockResolvedValueOnce({
      ...withBedroom,
      members: [
        { ...kitchen, volume: 60 },
        { ...bedroom, volume: 100 },
      ],
    });
    await upnpCommitVolume(0.8);
    expect(mockNative.setVolume).toHaveBeenLastCalledWith(80);
    expect(useUpnpBase.getState().group?.members.map((m) => m.volume)).toEqual([
      0.6, 1,
    ]);
  });

  it("sends the volume keys to the group, through the renderer's volume", async () => {
    await connect();
    activeRemoteTarget()?.setVolume?.(0.5);
    expect(mockNative.setVolume).toHaveBeenLastCalledWith(50);
  });

  it("forgets the group on disconnect", async () => {
    await connect();
    mockNative.groupState.mockResolvedValueOnce(withBedroom);
    await upnpRefreshGroup();
    await upnpDisconnect();
    expect(useUpnpBase.getState().group).toBeNull();
  });
});

describe("what the renderer is told to fetch", () => {
  const loaded = () =>
    mockNative.load.mock.calls.at(-1) as unknown as [string, { mime: string }];

  async function play(track: Track) {
    mockQueueState.queue = [track];
    mockQueueState.currentIndex = 0;
    await upnpConnect(device);
  }

  it("streams a Taddy episode from its enclosure, not from the server", async () => {
    await play({
      id: "11edddac-f3f5-4b1f-8dc3-da2b5f749937",
      url: "https://dts.podtrac.com/redirect.mp3/episode.mp3?x=1",
      source: "podcast",
      podcastSource: "taddy",
      audioUrl: "https://dts.podtrac.com/redirect.mp3/episode.mp3?x=1",
    });
    const [url, info] = loaded();
    expect(url).toBe("https://dts.podtrac.com/redirect.mp3/episode.mp3?x=1");
    expect(info.mime).toBe("audio/mpeg");
  });

  it("streams a downloaded Taddy episode from its enclosure", async () => {
    await play({
      id: "taddy-uuid",
      url: "file:///data/podcasts/episode.m4a",
      source: "podcast",
      podcastSource: "taddy",
      audioUrl: "https://cdn.example.com/episode.m4a",
    });
    const [url, info] = loaded();
    expect(url).toBe("https://cdn.example.com/episode.m4a");
    expect(info.mime).toBe("audio/mp4");
    expect(useUpnpBase.getState().connected).toBe(true);
  });

  it("streams a self-hosted feed episode from its enclosure", async () => {
    const enclosure = "https://feeds.example.com/ep1.mp3";
    const id = jest
      .requireActual("@/services/local/keys")
      .localPodcastEpisodeId(enclosure);
    await play({
      id,
      streamId: id,
      url: enclosure,
      source: "podcast",
      podcastSource: "server",
      contentType: "audio/mpeg",
    });
    expect(loaded()[0]).toBe(enclosure);
  });

  it("streams a server-hosted episode through its streamId", async () => {
    await play({
      id: "pe-1",
      streamId: "media-9",
      url: "http://server/rest/stream?id=media-9&u=x&t=y&s=z",
      source: "podcast",
      podcastSource: "server",
    });
    expect(loaded()[0]).toContain("/rest/stream?id=media-9");
  });

  it("streams internet radio from the station's own URL", async () => {
    await play({
      id: "radio-1",
      url: "https://stream.example.com/live",
      streamUrl: "https://stream.example.com/live",
      isRadio: true,
    });
    expect(loaded()[0]).toBe("https://stream.example.com/live");
  });
});

describe("end-of-track inference", () => {
  it("advances the queue when a played-through track stops near the end", async () => {
    await connect();
    push("PLAYING", 95, 100);
    push("STOPPED", 95, 100);
    expect(mockQueueState.next).toHaveBeenCalledTimes(1);
  });

  it("does not advance when the user paused and the renderer reports STOPPED", async () => {
    await connect();
    push("PLAYING", 40, 100);
    // Some renderers have no Pause and answer a pause with Stop. That must not
    // read as the track having finished, or pausing would skip a song.
    activeRemoteTarget()?.pause();
    await settle();
    push("STOPPED", 40, 100);
    expect(mockQueueState.next).not.toHaveBeenCalled();
  });

  it("does not advance on the STOPPED a renderer reports while loading", async () => {
    await connect();
    // No PLAYING has been seen yet: this is the gap between accepting the URI
    // and starting it, not an ending.
    push("STOPPED", 0, 0);
    expect(mockQueueState.next).not.toHaveBeenCalled();
  });

  it("advances when the polls went quiet long enough for the track to finish", async () => {
    await connect();
    push("PLAYING", 30, 100, { at: 1_000 });
    push("STOPPED", 0, 100, { at: 71_000 });
    expect(mockQueueState.next).toHaveBeenCalledTimes(1);
  });

  it("does not advance after a gap too short to have reached the end", async () => {
    await connect();
    push("PLAYING", 30, 100, { at: 1_000 });
    push("STOPPED", 0, 100, { at: 21_000 });
    expect(mockQueueState.next).not.toHaveBeenCalled();
  });

  it("does not count a buffering stall as time played", async () => {
    await connect();
    push("PLAYING", 30, 100, { at: 1_000 });
    for (let at = 2_000; at <= 61_000; at += 1_000) {
      push("TRANSITIONING", 30, 100, { at });
    }
    push("STOPPED", 0, 100, { at: 62_000 });
    expect(mockQueueState.next).not.toHaveBeenCalled();
  });

  it("measures the gap on the report clock, not the time of day", async () => {
    await connect();
    jest.useFakeTimers();
    try {
      push("PLAYING", 30, 100, { at: 1_000 });
      jest.setSystemTime(Date.now() + 300_000);
      push("STOPPED", 0, 100, { at: 21_000 });
      expect(mockQueueState.next).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it("does not advance when playback stops far from the end", async () => {
    await connect();
    push("PLAYING", 30, 100);
    push("STOPPED", 30, 100);
    expect(mockQueueState.next).not.toHaveBeenCalled();
  });

  it("shows a track stopped from the renderer's own remote as paused where it was", async () => {
    await connect();
    push("PLAYING", 30, 100);
    // A stopped renderer reports its position as zero; the seek bar must not.
    push("STOPPED", 0, 100);
    const snapshot = activeRemoteTarget()?.readSnapshot();
    expect(snapshot?.playing).toBe(false);
    expect(snapshot?.currentTime).toBeCloseTo(30, 0);
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(activeRemoteTarget()?.readSnapshot().currentTime).toBeCloseTo(30, 0);
  });

  it("seeks back to where the renderer was stopped when play is pressed again", async () => {
    await connect();
    push("PLAYING", 30, 100);
    push("STOPPED", 0, 100);
    activeRemoteTarget()?.play();
    await settle();
    expect(mockNative.play).toHaveBeenCalledWith(30000);
  });

  it("forgets a pending resume once the renderer is seen playing on its own", async () => {
    await connect();
    push("PLAYING", 30, 100);
    push("STOPPED", 0, 100);
    // Someone pressed play on the renderer itself: it restarted from the top.
    push("PLAYING", 2, 100);
    mockNative.seek.mockClear();
    activeRemoteTarget()?.seekTo(50);
    await settle();
    expect(mockNative.seek).toHaveBeenCalledWith(50000);
  });

  it("advances only once when STOPPED repeats across polls", async () => {
    await connect();
    push("PLAYING", 95, 100);
    push("STOPPED", 95, 100);
    push("STOPPED", 95, 100);
    push("STOPPED", 95, 100);
    expect(mockQueueState.next).toHaveBeenCalledTimes(1);
  });

  it("advances when the renderer reports no duration at all", async () => {
    // Nothing to compare against, so a stop after playing is taken at face
    // value: advancing beats stalling forever on one track.
    mockQueueState.queue = [{ id: "t1" }, { id: "t2" }];
    mockQueueState.currentIndex = 0;
    mockQueueState.repeatMode = "off";
    await upnpConnect(device);
    push("PLAYING", 10, 0);
    push("STOPPED", 10, 0);
    expect(mockQueueState.next).toHaveBeenCalledTimes(1);
  });

  it("reloads the same track on repeat-one instead of moving the queue", async () => {
    await connect();
    mockQueueState.repeatMode = "one";
    push("PLAYING", 95, 100);
    push("STOPPED", 95, 100);
    // next() deliberately keeps the same index under repeat-one, so relying on
    // it would leave the renderer silent at the end of the song.
    expect(mockQueueState.next).not.toHaveBeenCalled();
    expect(mockNative.load).toHaveBeenCalledTimes(2);
  });

  it("stops rather than advancing past the end of the queue", async () => {
    await connect();
    mockQueueState.currentIndex = 1;
    push("PLAYING", 95, 100);
    mockNative.pause.mockClear();
    push("STOPPED", 95, 100);
    expect(mockQueueState.next).not.toHaveBeenCalled();
    expect(mockNative.pause).toHaveBeenCalled();
  });
});

describe("keeping the story straight across a handover", () => {
  it("drops a report taken before the load the app last asked for", async () => {
    await connect();
    push("PLAYING", 95, 100);
    // The queue moves on; the renderer is handed t2 (generation 2).
    moveQueueTo(1);
    expect(mockNative.load).toHaveBeenCalledTimes(2);
    // A poll that was already in flight reports the old track ending. It is
    // stamped with the old generation and must not count as t2 ending.
    push("STOPPED", 95, 100, { generation: 1 });
    expect(mockQueueState.next).not.toHaveBeenCalled();
  });

  it("does not skip the track it just loaded when the renderer stops the old one", async () => {
    await connect();
    push("PLAYING", 95, 100);
    moveQueueTo(1);
    await settle();
    // A real renderer goes PLAYING(old) -> STOPPED -> TRANSITIONING -> PLAYING(new),
    // and reports the old URI for a poll or two. None of that is t2 ending.
    const oldUri = "http://server/rest/stream?id=t1&u=x&t=y&s=q";
    push("PLAYING", 95, 100, { trackUri: oldUri });
    push("STOPPED", 95, 100, { trackUri: oldUri });
    push("TRANSITIONING", 0, 0, { trackUri: oldUri });
    expect(mockQueueState.next).not.toHaveBeenCalled();
    push("PLAYING", 1, 100, {
      trackUri: "http://server/rest/stream?id=t2&u=x&t=y&s=z",
    });
    expect(activeRemoteTarget()?.readSnapshot().playing).toBe(true);
  });

  it("does not advance on a STOPPED about a track the renderer no longer holds for us", async () => {
    await connect();
    push("PLAYING", 95, 100, {
      trackUri: "http://server/rest/stream?id=other&u=1",
    });
    push("STOPPED", 95, 100, {
      trackUri: "http://server/rest/stream?id=other&u=1",
    });
    expect(mockQueueState.next).not.toHaveBeenCalled();
  });

  it("matches the renderer's URI by track id, not by the auth salt", async () => {
    await connect();
    push("PLAYING", 95, 100, {
      trackUri: "http://server/rest/stream?id=t1&u=x&t=other&s=salt",
    });
    push("STOPPED", 95, 100, {
      trackUri: "http://server/rest/stream?id=t1&u=x&t=other&s=salt",
    });
    expect(mockQueueState.next).toHaveBeenCalledTimes(1);
  });

  it("treats a transport error as a failed track, not an ending", async () => {
    await connect();
    push("PLAYING", 10, 100);
    push("STOPPED", 10, 100, { transportStatus: "ERROR_OCCURRED" });
    // Nobody pressed anything, so the next track gets one try.
    expect(mockQueueState.next).toHaveBeenCalledTimes(1);
    expect(mockRaiseNotice).not.toHaveBeenCalled();
  });

  it("holds the last track and says so on a transport error, rather than skipping past the end", async () => {
    await connect();
    moveQueueTo(1);
    await settle();
    push("PLAYING", 10, 100);
    push("STOPPED", 10, 100, { transportStatus: "ERROR_OCCURRED" });
    // `next()` past the tail would drop the current index and blank the player.
    expect(mockQueueState.next).not.toHaveBeenCalled();
    expect(mockRaiseNotice).toHaveBeenCalledWith(
      "REMOTE_TRACK_REFUSED",
      expect.objectContaining({ name: "Kitchen" }),
    );
  });

  it("ignores a load the renderer never saw because a newer one overtook it", async () => {
    await connect();
    mockNative.load.mockResolvedValueOnce({
      ok: false,
      reason: "superseded",
      generation: 2,
      trackUri: "",
    });
    moveQueueTo(1);
    await settle();
    expect(mockRaiseNotice).not.toHaveBeenCalled();
    expect(mockQueueState.next).not.toHaveBeenCalled();
  });
});

describe("a track the renderer will not take", () => {
  const refuse = () =>
    mockNative.load.mockImplementationOnce(async (...args: unknown[]) => ({
      ok: false,
      reason: "refused",
      generation: args[4] as number,
      trackUri: "",
    }));

  it("holds the queue where it is and tells the listener when they chose the track", async () => {
    await connect();
    refuse();
    moveQueueTo(1);
    await settle();
    expect(mockQueueState.next).not.toHaveBeenCalled();
    expect(mockRaiseNotice).toHaveBeenCalledWith(
      "REMOTE_TRACK_REFUSED",
      expect.objectContaining({ name: "Kitchen" }),
    );
    expect(activeRemoteTarget()?.readSnapshot().playing).toBe(false);
    expect(useUpnpBase.getState().connected).toBe(true);
  });

  it("names Tailscale as the cause when the stream is on a tailnet address", async () => {
    mockStreamOrigin = "https://music.example.ts.net";
    try {
      await connect();
      refuse();
      moveQueueTo(1);
      await settle();
      expect(mockRaiseNotice).toHaveBeenCalledWith(
        "REMOTE_TAILNET_UNREACHABLE",
        expect.objectContaining({ name: "Kitchen" }),
      );
      expect(mockRaiseNotice).not.toHaveBeenCalledWith(
        "REMOTE_TRACK_REFUSED",
        expect.anything(),
      );
    } finally {
      mockStreamOrigin = "http://server";
    }
  });

  it("does not blame the track when the renderer simply did not answer", async () => {
    await connect();
    mockNative.load.mockImplementationOnce(async (...args: unknown[]) => ({
      ok: false,
      reason: "unreachable",
      generation: args[4] as number,
      trackUri: "",
    }));
    moveQueueTo(1);
    await settle();
    expect(mockQueueState.next).not.toHaveBeenCalled();
    expect(mockRaiseNotice).not.toHaveBeenCalled();
    expect(activeRemoteTarget()?.readSnapshot().playing).toBe(false);
  });

  it("skips one bad track on its own when the queue advanced by itself, then stops", async () => {
    mockQueueState.queue = [
      TRACK,
      { id: "t2", duration: 100 },
      { id: "t3", duration: 100 },
      { id: "t4", duration: 100 },
    ];
    mockQueueState.currentIndex = 0;
    mockQueueState.repeatMode = "off";
    await upnpConnect(device);
    mockQueueState.next.mockImplementation(() =>
      moveQueueTo((mockQueueState.currentIndex ?? 0) + 1),
    );
    push("PLAYING", 95, 100);
    refuse();
    refuse();
    push("STOPPED", 95, 100);
    await settle();
    await settle();
    // t1 ended -> t2 refused -> t3 tried once more -> refused -> hold and say so.
    expect(mockQueueState.currentIndex).toBe(2);
    expect(mockRaiseNotice).toHaveBeenCalledTimes(1);
  });

  it("doesn't blame the network for a type the renderer refused outright", async () => {
    // The phone served the track and nothing fetched it, but a SOAP refusal
    // means the renderer never tried.
    mockRelayUnreached.value = true;
    try {
      await connect();
      refuse();
      moveQueueTo(1);
      await settle();
      expect(mockRaiseNotice).toHaveBeenCalledWith(
        "REMOTE_TRACK_REFUSED",
        expect.anything(),
      );
      expect(mockRaiseNotice).not.toHaveBeenCalledWith(
        "REMOTE_RELAY_UNREACHED",
        expect.anything(),
      );
    } finally {
      mockRelayUnreached.value = false;
    }
  });

  it("says the renderer can't reach the phone when it took the track and never fetched it", async () => {
    mockRelayUnreached.value = true;
    try {
      await connect();
      mockNative.load.mockImplementationOnce(async (...args: unknown[]) => ({
        ok: false,
        reason: "error",
        generation: args[4] as number,
        trackUri: "",
      }));
      moveQueueTo(1);
      await settle();
      expect(mockRaiseNotice).toHaveBeenCalledWith(
        "REMOTE_RELAY_UNREACHED",
        expect.objectContaining({ name: "Kitchen" }),
      );
    } finally {
      mockRelayUnreached.value = false;
    }
  });

  it("plays a track the renderer couldn't fetch through this phone, and says so once it plays", async () => {
    mockRelay.canFallBack = true;
    await connect();
    mockNative.load.mockImplementationOnce(async (...args: unknown[]) => ({
      ok: false,
      reason: "error",
      generation: args[4] as number,
      trackUri: "",
    }));
    moveQueueTo(1);
    await settle();
    expect(mockNative.load.mock.calls.at(-1)?.[0]).toBe(mockRelayUrl("t2"));
    expect(mockRaiseNotice).not.toHaveBeenCalled();
    push("PLAYING", 1, 100);
    expect(mockRaiseNotice).toHaveBeenCalledWith("REMOTE_RELAY_FALLBACK", {
      name: "Kitchen",
    });
  });

  it("retries through this phone when the renderer couldn't find the URL", async () => {
    mockRelay.canFallBack = true;
    await connect();
    mockNative.load.mockImplementationOnce(async (...args: unknown[]) => ({
      ok: false,
      reason: "refused",
      faultCode: 716,
      generation: args[4] as number,
      trackUri: "",
    }));
    moveQueueTo(1);
    await settle();
    expect(mockNative.load.mock.calls.at(-1)?.[0]).toBe(mockRelayUrl("t2"));
    expect(mockRaiseNotice).not.toHaveBeenCalled();
  });

  it("doesn't retry a track the renderer refused for any other reason", async () => {
    mockRelay.canFallBack = true;
    await connect();
    mockNative.load.mockImplementationOnce(async (...args: unknown[]) => ({
      ok: false,
      reason: "refused",
      faultCode: 714,
      generation: args[4] as number,
      trackUri: "",
    }));
    moveQueueTo(1);
    await settle();
    expect(mockRelay.active).toBe(false);
    expect(mockRaiseNotice).toHaveBeenCalledWith(
      "REMOTE_TRACK_REFUSED",
      expect.anything(),
    );
  });

  it("moves the playing track onto the phone when the switch is turned on", async () => {
    await connect();
    push("PLAYING", 30, 100);
    changeRelayPreference(true);
    await settle();
    expect(mockNative.load.mock.calls.at(-1)?.[0]).toBe(mockRelayUrl("t1"));
    expect(mockNative.load.mock.calls.at(-1)?.[2]).toBe(true);
  });

  it("retries through this phone on a transport error before the track ever played", async () => {
    mockRelay.canFallBack = true;
    await connect();
    push("STOPPED", 0, 100, { transportStatus: "ERROR_OCCURRED" });
    await settle();
    expect(mockNative.load.mock.calls.at(-1)?.[0]).toBe(mockRelayUrl("t1"));
    expect(mockQueueState.next).not.toHaveBeenCalled();
  });

  it("keeps the first track's connection when the retry through the phone works", async () => {
    mockRelay.canFallBack = true;
    mockNative.load.mockImplementationOnce(async (...args: unknown[]) => ({
      ok: false,
      reason: "error",
      generation: args[4] as number,
      trackUri: "",
    }));
    mockQueueState.queue = [TRACK];
    mockQueueState.currentIndex = 0;
    expect(await upnpConnect(device)).toBe(true);
    expect(mockNative.disconnect).not.toHaveBeenCalled();
  });

  it("still disconnects when the first track fails through the phone too", async () => {
    mockRelay.canFallBack = true;
    const fail = async (...args: unknown[]) => ({
      ok: false,
      reason: "error",
      generation: args[4] as number,
      trackUri: "",
    });
    mockNative.load.mockImplementationOnce(fail).mockImplementationOnce(fail);
    mockQueueState.queue = [TRACK];
    mockQueueState.currentIndex = 0;
    expect(await upnpConnect(device)).toBe(false);
    expect(mockRelay.active).toBe(false);
  });

  it("doesn't retry through the phone when the renderer itself stopped answering", async () => {
    mockRelay.canFallBack = true;
    await connect();
    mockNative.load.mockImplementationOnce(async (...args: unknown[]) => ({
      ok: false,
      reason: "unreachable",
      generation: args[4] as number,
      trackUri: "",
    }));
    moveQueueTo(1);
    await settle();
    expect(mockRelay.active).toBe(false);
  });

  it("reports a failed load once, not again when the next poll still carries the error", async () => {
    mockRelayUnreached.value = true;
    try {
      await connect();
      mockNative.load.mockImplementationOnce(async (...args: unknown[]) => ({
        ok: false,
        reason: "error",
        generation: args[4] as number,
        trackUri: "",
      }));
      moveQueueTo(1);
      await settle();
      push("STOPPED", 0, 100, { transportStatus: "ERROR_OCCURRED" });
      expect(mockRaiseNotice).toHaveBeenCalledTimes(1);
    } finally {
      mockRelayUnreached.value = false;
    }
  });

  it("keeps the connection when the listener skips during the first handover", async () => {
    mockQueueState.queue = [TRACK, { id: "t2", duration: 100 }];
    mockQueueState.currentIndex = 0;
    let finishFirst: (value: unknown) => void = () => {};
    mockNative.load.mockImplementationOnce(
      (...args: unknown[]) =>
        new Promise((resolve) => {
          finishFirst = () =>
            resolve({
              ok: false,
              reason: "superseded",
              generation: args[4] as number,
              trackUri: "",
            });
        }),
    );
    const connecting = upnpConnect(device);
    await settle();
    moveQueueTo(1);
    await settle();
    finishFirst(undefined);
    expect(await connecting).toBe(true);
    expect(useUpnpBase.getState().connected).toBe(true);
    expect(mockNative.disconnect).not.toHaveBeenCalled();
  });

  it("does not resume this device on a failed connect from a state the renderer never reached", async () => {
    mockQueueState.queue = [TRACK];
    mockQueueState.currentIndex = 0;
    localPlayer.playing = true;
    refuse();
    const ok = await upnpConnect(device);
    expect(ok).toBe(false);
    expect(useUpnpBase.getState().connected).toBe(false);
    // The phone was playing before the attempt, so it plays again after it.
    expect(mockTakeOverFromRemote).toHaveBeenCalledWith(0, true);
  });
});

describe("transport commands", () => {
  it("shows the pause at once and ignores the poll that was already on its way", async () => {
    await connect();
    push("PLAYING", 30, 100);
    let resolvePause: (r: { ok: boolean; stoppedInstead: boolean }) => void =
      () => {};
    mockNative.pause.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolvePause = resolve;
        }),
    );
    activeRemoteTarget()?.pause();
    expect(activeRemoteTarget()?.isPlaying()).toBe(false);
    // Taken before the pause landed; contradicts it, and is not believed.
    push("PLAYING", 31, 100);
    expect(activeRemoteTarget()?.isPlaying()).toBe(false);
    resolvePause({ ok: true, stoppedInstead: false });
    await settle();
    expect(activeRemoteTarget()?.isPlaying()).toBe(false);
  });

  it("undoes the guess when the renderer refuses the command", async () => {
    await connect();
    push("PLAYING", 30, 100);
    mockNative.pause.mockResolvedValueOnce({
      ok: false,
      stoppedInstead: false,
    });
    activeRemoteTarget()?.pause();
    await settle();
    expect(activeRemoteTarget()?.isPlaying()).toBe(true);
  });

  it("shows where a handover made while paused will resume, not the renderer's zero", async () => {
    localPlayer.playing = false;
    mockQueueState.queue = [TRACK];
    mockQueueState.currentIndex = 0;
    jest
      .spyOn(jest.requireMock("@/services/player"), "getCurrentTime")
      .mockReturnValue(16);
    try {
      await upnpConnect(device);
      push("PAUSED_PLAYBACK", 0, 100);
      expect(activeRemoteTarget()?.readSnapshot().currentTime).toBeCloseTo(
        16,
        0,
      );
      activeRemoteTarget()?.play();
      await settle();
      expect(mockNative.play).toHaveBeenCalledWith(16000);
    } finally {
      localPlayer.playing = true;
    }
  });

  it("seeks back on resume when the renderer had to stop instead of pausing", async () => {
    await connect();
    const now = jest.spyOn(Date, "now").mockReturnValue(Date.now());
    try {
      push("PLAYING", 40, 100);
      mockNative.pause.mockResolvedValueOnce({
        ok: true,
        stoppedInstead: true,
      });
      activeRemoteTarget()?.pause();
      await settle();
      activeRemoteTarget()?.play();
      await settle();
      expect(mockNative.play).toHaveBeenCalledWith(40000);
    } finally {
      now.mockRestore();
    }
  });

  it("toggles from the state it just asked for, not the last poll", async () => {
    await connect();
    push("PLAYING", 30, 100);
    activeRemoteTarget()?.togglePlayPause();
    activeRemoteTarget()?.togglePlayPause();
    await settle();
    expect(mockNative.pause).toHaveBeenCalledTimes(1);
    expect(mockNative.play).toHaveBeenCalledTimes(1);
  });
});

describe("a renderer that stops answering", () => {
  it("brings playback back to this device, paused, and says so", async () => {
    await connect();
    push("PLAYING", 50, 100);
    mockLostListener?.({ deviceId: "uuid-1" });
    expect(useUpnpBase.getState().connected).toBe(false);
    expect(mockTakeOverFromRemote).toHaveBeenCalledWith(
      expect.any(Number),
      false,
    );
    const [position] = mockTakeOverFromRemote.mock.calls[0] as [number];
    expect(position).toBeGreaterThanOrEqual(50);
    expect(mockRaiseNotice).toHaveBeenCalledWith("REMOTE_LOST", {
      name: "Kitchen",
    });
  });

  it("resumes from the last position the renderer confirmed, not the clock that ran on", async () => {
    await connect();
    push("PLAYING", 50, 100);
    // The native side waits several seconds of silence before giving up; the
    // seek bar kept moving through them, but the renderer did not.
    await new Promise((resolve) => setTimeout(resolve, 60));
    mockLostListener?.({ deviceId: "uuid-1" });
    const [position] = mockTakeOverFromRemote.mock.calls[0] as [number];
    expect(position).toBe(50);
  });
});

describe("finding renderers", () => {
  it("lists a renderer the moment the native side reports it, before the search ends", async () => {
    upnpStartDiscovery();
    expect(mockDeviceListener).not.toBeNull();
    mockDeviceListener?.({
      ...device,
      id: "uuid-9",
      name: "Bedroom",
      address: "192.168.1.9",
    });
    expect(useUpnpBase.getState().devices.map((d) => d.name)).toContain(
      "Bedroom",
    );
  });

  it("asks renderers played to before for themselves directly when the picker opens", async () => {
    await connect();
    await upnpDisconnect();
    expect(useUpnpBase.getState().seen[0]?.id).toBe("uuid-1");
    mockNative.describe.mockResolvedValueOnce({
      ...device,
      name: "Kitchen (back)",
    });
    upnpStartDiscovery();
    await settle();
    expect(mockNative.describe).toHaveBeenCalledWith("uuid-1", device.location);
    expect(mockNative.startListening).toHaveBeenCalled();
    expect(useUpnpBase.getState().devices.map((d) => d.name)).toContain(
      "Kitchen (back)",
    );
    upnpStopDiscovery();
    expect(mockNative.stopListening).toHaveBeenCalled();
  });

  it("drops a listed renderer that no longer answers at its own address", async () => {
    upnpStartDiscovery();
    mockDeviceListener?.({ ...device, id: "uuid-9", name: "Bedroom" });
    mockNative.describe.mockResolvedValue(null);
    upnpStartDiscovery();
    await settle();
    expect(mockNative.describe).toHaveBeenCalledWith("uuid-9", device.location);
    expect(useUpnpBase.getState().devices).toHaveLength(0);
  });

  it("keeps the renderer in use listed, whatever the probe says", async () => {
    await connect();
    mockNative.describe.mockResolvedValue(null);
    upnpStartDiscovery();
    await settle();
    expect(useUpnpBase.getState().devices.map((d) => d.id)).toContain("uuid-1");
  });

  it("lists the renderer in use straight away on a process that has no list yet", async () => {
    await connect();
    // A restart keeps the session and what was played to, not the scan results.
    useUpnpBase.setState({ devices: [] });
    upnpStartDiscovery();
    expect(useUpnpBase.getState().devices.map((d) => d.name)).toEqual([
      "Kitchen",
    ]);
  });

  it("picks up where another output was and hands back there if the renderer never answers", async () => {
    mockQueueState.queue = [TRACK, { id: "t2", duration: 100 }];
    mockQueueState.currentIndex = 0;
    mockHandOverPlayback.mockReturnValueOnce({
      position: 150,
      playing: false,
      fromRemote: true,
    });
    mockNative.connect.mockResolvedValueOnce(false);
    expect(await upnpConnect(device)).toBe(false);
    expect(mockTakeOverFromRemote).toHaveBeenCalledWith(150, false);
  });

  it("starts the renderer where another output was playing", async () => {
    mockQueueState.queue = [TRACK, { id: "t2", duration: 100 }];
    mockQueueState.currentIndex = 0;
    mockHandOverPlayback.mockReturnValueOnce({
      position: 150,
      playing: true,
      fromRemote: true,
    });
    await upnpConnect(device);
    const [, , autoplay, startPositionMs] = mockNative.load.mock
      .calls[0] as unknown as [string, unknown, boolean, number];
    expect(autoplay).toBe(true);
    expect(startPositionMs).toBe(150_000);
  });

  it("announces itself loading at the handed-over position, not idle at 0", async () => {
    mockQueueState.queue = [TRACK, { id: "t2", duration: 100 }];
    mockQueueState.currentIndex = 0;
    mockHandOverPlayback.mockReturnValueOnce({
      position: 42,
      playing: true,
      fromRemote: true,
    });
    const seen: { playing: boolean; buffering: boolean; at: number }[] = [];
    const unsubscribe = subscribeRemoteChange(() => {
      const snapshot = activeRemoteTarget()?.readSnapshot();
      if (snapshot) {
        seen.push({
          playing: snapshot.playing,
          buffering: snapshot.buffering,
          at: Math.round(snapshot.currentTime),
        });
      }
    });
    try {
      await upnpConnect(device);
    } finally {
      unsubscribe();
    }
    expect(seen[0]).toEqual({ playing: false, buffering: true, at: 42 });
  });

  it("forgets a renderer that is listed but cannot be connected to", async () => {
    upnpStartDiscovery();
    mockDeviceListener?.({ ...device, id: "uuid-9", name: "Bedroom" });
    mockNative.connect.mockResolvedValueOnce(false);
    const connected = await upnpConnect({ ...device, id: "uuid-9" });
    expect(connected).toBe(false);
    expect(useUpnpBase.getState().devices).toHaveLength(0);
  });
});

describe("remote target", () => {
  it("restarts the track rather than going back when past the threshold", async () => {
    await connect();
    push("PLAYING", 30, 100);
    activeRemoteTarget()?.skipPrevious();
    await settle();
    expect(mockQueueState.previous).not.toHaveBeenCalled();
    expect(mockNative.seek).toHaveBeenCalledWith(0);
  });

  it("goes to the previous track when near the start", async () => {
    await connect();
    mockQueueState.currentIndex = 1;
    push("PLAYING", 1, 100);
    activeRemoteTarget()?.skipPrevious();
    expect(mockQueueState.previous).toHaveBeenCalledTimes(1);
  });

  it("reports a position that advances between polls", async () => {
    await connect();
    push("PLAYING", 10, 100);
    const first = activeRemoteTarget()?.readSnapshot().currentTime ?? 0;
    await new Promise((resolve) => setTimeout(resolve, 60));
    const second = activeRemoteTarget()?.readSnapshot().currentTime ?? 0;
    // The renderer only reports once a second; a seek bar that stepped at that
    // rate would visibly stutter.
    expect(second).toBeGreaterThan(first);
    expect(second).toBeLessThan(11);
  });

  it("never reports a position past the end of the track", async () => {
    await connect();
    push("PLAYING", 100, 100);
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(
      activeRemoteTarget()?.readSnapshot().currentTime,
    ).toBeLessThanOrEqual(100);
  });

  it("can be released for another output without handing playback back here", async () => {
    await connect();
    push("PLAYING", 30, 100);
    await activeRemoteTarget()?.release();
    expect(mockNative.disconnect).toHaveBeenCalled();
    expect(mockTakeOverFromRemote).not.toHaveBeenCalled();
    expect(activeRemoteTarget()).toBeNull();
  });
});

describe("resuming after a restart", () => {
  const savedSession = {
    deviceId: "uuid-1",
    deviceName: "Kitchen",
    address: "192.168.1.50",
    location: device.location,
    trackId: "t1",
    trackUrl: "http://server/rest/stream?id=t1&u=x&t=y&s=z",
  };
  const probe = (playbackState: string, trackUri = savedSession.trackUrl) => ({
    playbackState,
    positionMs: 42_000,
    durationMs: 100_000,
    trackUri,
  });

  beforeEach(() => {
    mockQueueState.queue = [TRACK, { id: "t2", duration: 100 }];
    mockQueueState.currentIndex = 0;
    localPlayer.playing = false;
    useUpnpBase.getState().setSession(savedSession);
    mockNative.describe.mockResolvedValue(device);
  });

  const expectDropped = () => {
    expect(useUpnpBase.getState().pendingResume).toBe(false);
    expect(useUpnpBase.getState().session).toBeNull();
    expect(mockNative.connect).not.toHaveBeenCalled();
    expect(mockNative.disconnect).not.toHaveBeenCalled();
  };

  it("prompts when the renderer is still playing our track", async () => {
    mockNative.probe.mockResolvedValue(probe("PLAYING"));
    await initUpnpOnLaunch();
    expect(useUpnpBase.getState().pendingResume).toBe(true);
    expect(useUpnpBase.getState().connected).toBe(false);
    expect(mockNative.describe).toHaveBeenCalledWith("uuid-1", device.location);
    expect(mockNative.search).not.toHaveBeenCalled();
  });

  it("prompts when the renderer holds our track paused, as a swipe-away leaves it", async () => {
    mockNative.probe.mockResolvedValue(probe("PAUSED_PLAYBACK"));
    await initUpnpOnLaunch();
    expect(useUpnpBase.getState().pendingResume).toBe(true);
  });

  it("falls back to the duration when the renderer does not report what it holds", async () => {
    mockNative.probe.mockResolvedValue(probe("PLAYING", ""));
    await initUpnpOnLaunch();
    expect(useUpnpBase.getState().pendingResume).toBe(true);
  });

  it("drops the session when a renderer reporting no URI holds something of another length", async () => {
    mockNative.probe.mockResolvedValue({
      ...probe("PLAYING", ""),
      durationMs: 245_000,
    });
    await initUpnpOnLaunch();
    expectDropped();
  });

  it("drops the session when a renderer reports neither URI nor duration", async () => {
    mockNative.probe.mockResolvedValue({
      ...probe("PLAYING", ""),
      durationMs: 0,
    });
    await initUpnpOnLaunch();
    expectDropped();
  });

  it("matches the URI even when the renderer hands it back escaped", async () => {
    mockNative.probe.mockResolvedValue(
      probe(
        "PLAYING",
        " http://server/rest/stream?id=t1&amp;u=x&amp;t=y&amp;s=z ",
      ),
    );
    await initUpnpOnLaunch();
    expect(useUpnpBase.getState().pendingResume).toBe(true);
  });

  it("drops a renderer that has moved on to something else without touching it", async () => {
    mockNative.probe.mockResolvedValue(
      probe("PLAYING", "http://elsewhere/other.mp3"),
    );
    await initUpnpOnLaunch();
    expectDropped();
  });

  it("drops an idle renderer: the track ended and there is nothing to resume", async () => {
    mockNative.probe.mockResolvedValue(probe("STOPPED"));
    await initUpnpOnLaunch();
    expectDropped();
  });

  it("drops the session when the renderer cannot be found", async () => {
    mockNative.describe.mockResolvedValue(null);
    await initUpnpOnLaunch();
    expect(mockNative.search).toHaveBeenCalled();
    expectDropped();
  });

  it("finds a renderer by UDN through a search when its address changed", async () => {
    mockNative.describe.mockResolvedValue(null);
    mockNative.search.mockResolvedValue([
      { ...device, address: "192.168.1.77" },
    ]);
    mockNative.probe.mockResolvedValue(probe("PLAYING"));
    await initUpnpOnLaunch();
    expect(useUpnpBase.getState().pendingResume).toBe(true);
  });

  it("does not search for a renderer that never gave a UDN", async () => {
    useUpnpBase.getState().setSession({
      ...savedSession,
      deviceId: savedSession.address,
    });
    mockNative.describe.mockResolvedValue(null);
    await initUpnpOnLaunch();
    expect(mockNative.search).not.toHaveBeenCalled();
    expectDropped();
  });

  it("drops the session off Wi-Fi", async () => {
    netState.type = "cellular";
    mockNative.probe.mockResolvedValue(probe("PLAYING"));
    await initUpnpOnLaunch();
    expect(mockNative.describe).not.toHaveBeenCalled();
    expectDropped();
  });

  it("waits for the network to be known before deciding", async () => {
    netState.type = "unknown";
    mockNative.probe.mockResolvedValue(probe("PLAYING"));
    const launch = initUpnpOnLaunch();
    await Promise.resolve();
    expect(mockNative.describe).not.toHaveBeenCalled();
    for (const cb of mockConnectionListeners) cb("wifi");
    await launch;
    expect(useUpnpBase.getState().pendingResume).toBe(true);
  });

  it("does not prompt when the session was replaced while the network was being asked", async () => {
    netState.type = "unknown";
    mockNative.probe.mockResolvedValue(probe("PLAYING"));
    const launch = initUpnpOnLaunch();
    await Promise.resolve();
    useUpnpBase.getState().setSession(null);
    for (const cb of mockConnectionListeners) cb("wifi");
    await launch;
    expect(useUpnpBase.getState().pendingResume).toBe(false);
    expect(useUpnpBase.getState().session).toBeNull();
    await reattach();
    expect(mockNative.connect).not.toHaveBeenCalled();
  });

  it("leaves another scope's session alone when the check ends in a drop", async () => {
    netState.type = "unknown";
    mockNative.describe.mockResolvedValue(null);
    const otherScopes = { ...savedSession, deviceId: "uuid-9", trackId: "t9" };
    const launch = initUpnpOnLaunch();
    await Promise.resolve();
    useUpnpBase.getState().setSession(otherScopes);
    for (const cb of mockConnectionListeners) cb("wifi");
    await launch;
    expect(useUpnpBase.getState().pendingResume).toBe(false);
    expect(useUpnpBase.getState().session).toBe(otherScopes);
  });

  it("release withdraws a pending resume prompt", async () => {
    mockNative.probe.mockResolvedValue(probe("PLAYING"));
    await initUpnpOnLaunch();
    expect(useUpnpBase.getState().pendingResume).toBe(true);
    await upnpRelease();
    expect(useUpnpBase.getState().pendingResume).toBe(false);
    expect(useUpnpBase.getState().session).toBeNull();
    await reattach();
    expect(mockNative.connect).not.toHaveBeenCalled();
  });

  it("drops the session when the queue no longer sits on the track it held", async () => {
    mockQueueState.currentIndex = 1;
    mockNative.probe.mockResolvedValue(probe("PLAYING"));
    await initUpnpOnLaunch();
    expect(mockNative.describe).not.toHaveBeenCalled();
    expectDropped();
  });

  it("stands down while a jukebox session is active", async () => {
    mockJukebox.active = true;
    await initUpnpOnLaunch();
    expectDropped();
  });

  it("stands down on a server that cannot stream to a renderer", async () => {
    mockCapabilities.remoteStreamableUrl = false;
    await initUpnpOnLaunch();
    expectDropped();
  });

  it("does not prompt when the user has already started playing here", async () => {
    mockNative.probe.mockResolvedValue(probe("PLAYING"));
    localPlayer.playing = true;
    await initUpnpOnLaunch();
    expectDropped();
  });

  it("resume takes the renderer back from where it is, without reloading the track", async () => {
    mockNative.probe.mockResolvedValue(probe("PLAYING"));
    await initUpnpOnLaunch();
    await reattach();
    expect(mockNative.connect).toHaveBeenCalledWith(
      "uuid-1",
      savedSession.trackUrl,
    );
    expect(mockNative.load).not.toHaveBeenCalled();
    expect(useUpnpBase.getState().connected).toBe(true);
    expect(useUpnpBase.getState().session?.trackId).toBe("t1");
    const target = activeRemoteTarget();
    expect(target?.id).toBe("upnp");
    expect(target?.isPlaying()).toBe(true);
    expect(target?.getCurrentTime()).toBeCloseTo(42, 0);
  });

  it("resume adopts the play the renderer kept going before it reports on it", async () => {
    mockNative.probe.mockResolvedValue(probe("PLAYING"));
    await initUpnpOnLaunch();
    mockAdoptRemotePlay.mockImplementationOnce(() => {
      expect(activeRemoteTarget()).toBeNull();
    });
    await reattach();
    expect(mockAdoptRemotePlay).toHaveBeenCalledWith(42);
  });

  it("resume seeds the end-of-track inference so the track's ending still advances", async () => {
    mockNative.probe.mockResolvedValue(probe("PLAYING"));
    await initUpnpOnLaunch();
    await reattach();
    push("STOPPED", 96, 100);
    expect(mockQueueState.next).toHaveBeenCalled();
  });

  it("resume of a paused renderer reports it paused", async () => {
    mockNative.probe.mockResolvedValue(probe("PAUSED_PLAYBACK"));
    await initUpnpOnLaunch();
    await reattach();
    expect(activeRemoteTarget()?.isPlaying()).toBe(false);
    push("STOPPED", 96, 100);
    expect(mockQueueState.next).not.toHaveBeenCalled();
  });

  it("play here stops the renderer and continues locally from its position", async () => {
    mockNative.probe.mockResolvedValue(probe("PLAYING"));
    await initUpnpOnLaunch();
    await takeOverLocally();
    expect(mockNative.connect).toHaveBeenCalledWith(
      "uuid-1",
      savedSession.trackUrl,
    );
    expect(mockNative.disconnect).toHaveBeenCalled();
    expect(useUpnpBase.getState().connected).toBe(false);
    expect(useUpnpBase.getState().session).toBeNull();
    expect(mockTakeOverFromRemote).toHaveBeenCalledWith(42, true);
  });

  it("play here on a paused renderer stays paused on this device", async () => {
    mockNative.probe.mockResolvedValue(probe("PAUSED_PLAYBACK"));
    await initUpnpOnLaunch();
    await takeOverLocally();
    expect(mockTakeOverFromRemote).toHaveBeenCalledWith(42, false);
  });

  it("falls back to this device when the renderer refuses the reconnection", async () => {
    mockNative.probe.mockResolvedValue(probe("PLAYING"));
    await initUpnpOnLaunch();
    mockNative.connect.mockResolvedValue(false);
    await reattach();
    expect(useUpnpBase.getState().connected).toBe(false);
    expect(useUpnpBase.getState().session).toBeNull();
    expect(mockTakeOverFromRemote).toHaveBeenCalledWith(42, true);
  });
});

describe("castMime", () => {
  beforeEach(() => {
    mockCellularStreamingFormat.value = "same";
    netState.isCellular = false;
  });

  it("uses the transcode target when the server is transcoding", () => {
    mockStreamingFormat.value = "mp3";
    // The source is FLAC but MP3 is what will arrive, and the renderer decides
    // from what it is told, not from what the file used to be.
    expect(castMime({ id: "t", url: "u", suffix: "flac" })).toBe("audio/mpeg");
  });

  it("uses the source format when streaming untouched", () => {
    mockStreamingFormat.value = "raw";
    expect(castMime({ id: "t", url: "u", suffix: "flac" })).toBe("audio/flac");
    expect(castMime({ id: "t", url: "u", suffix: "mp3" })).toBe("audio/mpeg");
    expect(castMime({ id: "t", url: "u", suffix: "opus" })).toBe("audio/ogg");
    expect(castMime({ id: "t", url: "u", suffix: "m4a" })).toBe("audio/mp4");
    expect(castMime({ id: "t", url: "u", suffix: "wav" })).toBe("audio/wav");
  });

  it("follows the cellular format, like the stream URL does", () => {
    mockStreamingFormat.value = "raw";
    mockCellularStreamingFormat.value = "opus";
    netState.isCellular = true;
    // The URL asks for Opus on cellular, so announcing the source FLAC would
    // describe bytes the server is never going to send.
    expect(castMime({ id: "t", url: "u", suffix: "flac" })).toBe("audio/ogg");
  });

  it("is case-insensitive about the suffix", () => {
    mockStreamingFormat.value = "raw";
    expect(castMime({ id: "t", url: "u", suffix: "FLAC" })).toBe("audio/flac");
  });

  it("ignores the streaming format for a library track, which no server transcodes", () => {
    // The format is a global setting a Navidrome session may have left on Opus;
    // a FLAC off an SMB share or this phone still arrives as FLAC.
    mockStreamingFormat.value = "opus";
    expect(
      castMime({
        id: localTrackId("smb:/Music/a.flac"),
        url: "u",
        suffix: "flac",
      }),
    ).toBe("audio/flac");
  });

  it("ignores the transcode target for audio the server never serves", () => {
    mockStreamingFormat.value = "opus";
    expect(
      castMime(
        {
          id: "t",
          url: "u",
          source: "podcast",
          podcastSource: "taddy",
          audioUrl: "https://cdn.example.com/ep.mp3",
        },
        "https://cdn.example.com/ep.mp3",
      ),
    ).toBe("audio/mpeg");
    expect(
      castMime({
        id: "r",
        url: "https://radio.example.com/live",
        isRadio: true,
      }),
    ).toBe("audio/mpeg");
  });

  it("still applies the transcode target to a server-hosted episode", () => {
    mockStreamingFormat.value = "opus";
    expect(
      castMime({
        id: "pe-1",
        url: "u",
        source: "podcast",
        podcastSource: "server",
        streamId: "media-9",
      }),
    ).toBe("audio/ogg");
  });

  it("describes an episode by its enclosure type, then its file extension", () => {
    const episode = {
      id: "t",
      url: "u",
      source: "podcast",
      podcastSource: "taddy",
      audioUrl: "x",
    };
    expect(
      castMime({ ...episode, contentType: "audio/x-m4a" }, "https://a/b.mp3"),
    ).toBe("audio/mp4");
    expect(castMime(episode, "https://a/b.m4a?token=1")).toBe("audio/mp4");
    expect(castMime(episode, "https://a/b")).toBe("audio/mpeg");
  });

  it("falls back to audio rather than letting the renderer guess", () => {
    mockStreamingFormat.value = "raw";
    // Guessing is what makes a renderer announce a track as video and refuse it.
    expect(castMime({ id: "t", url: "u", suffix: "xyz" })).toBe("audio/mpeg");
    expect(castMime({ id: "t", url: "u" })).toBe("audio/mpeg");
  });
});
