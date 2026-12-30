// A station's stream announces each song as it starts. It must reach the OS
// controls, leave the queue entry (the station) alone, and never outlive the
// stream it came from.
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
  const listeners: Record<string, (payload: unknown) => void> = {};
  const player = {
    listeners,
    play: jest.fn(),
    pause: jest.fn(),
    remove: jest.fn(),
    replace: jest.fn(),
    seekTo: jest.fn(),
    addListener: jest.fn((event: string, cb: (payload: unknown) => void) => {
      listeners[event] = cb;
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
  return { createAudioPlayer: () => player, setAudioModeAsync: jest.fn() };
});

jest.mock("@/services/backend/streaming", () => ({
  streamUrl: (id: string) => `https://server/stream/${id}`,
  trackTranscodeInfo: () => ({ active: false, fromLabel: null, toLabel: null }),
}));
jest.mock("@/services/backend/mediaAnnotation", () => ({
  scrobble: jest.fn(async () => undefined),
  reportPlayback: jest.fn(async () => undefined),
}));
jest.mock("@/services/endlessRadio", () => ({
  fetchEndlessExtension: jest.fn(async () => []),
}));
const mockOnline = jest.fn(() => true);
jest.mock("@/services/network", () => ({
  getIsOnline: () => mockOnline(),
  getServerReachable: () => true,
  getIsEffectivelyOnline: () => mockOnline(),
  subscribeEffectiveOnline: jest.fn(() => jest.fn()),
  probeServer: jest.fn(),
  subscribeRouteSwap: jest.fn(() => jest.fn()),
}));
jest.mock("@/config/i18n", () => ({
  __esModule: true,
  default: { t: (key: string) => key, language: "en" },
  applyZodLocale: jest.fn(),
}));

jest.mock("@/services/lockScreenArtwork", () => ({
  cachedArtworkUri: () => undefined,
  ensureArtworkCached: jest.fn(async () => undefined),
  clearArtworkCache: jest.fn(),
  lockScreenPlaceholderUri: () => "file:///cache/placeholder.png",
}));

import { ensureArtworkCached } from "@/services/lockScreenArtwork";
import { registerRemoteTarget } from "@/services/playback/remoteTarget";
import { playTracks } from "@/services/player";
import useQueue, { type QueueTrack } from "@/stores/queue";
import useRadioNowPlaying from "@/stores/radioNowPlaying";

// biome-ignore lint/suspicious/noExplicitAny: test-only handle on the engine
const engine = () => (globalThis as any).__audioPlayer;
const announce = (title: string, url = WYEP.url) =>
  engine().listeners.streamTitle({ title, artist: null, url });
const shown = () => engine().updateLockScreenMetadata.mock.lastCall?.[0];
const liveSong = () => useRadioNowPlaying.getState().song;

const station = (id: string, name: string): QueueTrack => ({
  id,
  url: `https://radio.example/${id}`,
  title: name,
  artist: "https://home.page",
  isRadio: true,
});
const WYEP = station("wyep", "91.3 WYEP");
const FIP = station("fip", "FIP");

let remoteActive = false;
let remoteChanged = () => {};
registerRemoteTarget({
  id: "test",
  isActive: () => remoteActive,
  readSnapshot: () => ({
    playing: false,
    buffering: false,
    currentTime: 0,
    duration: 0,
  }),
  subscribe: (onChange: () => void) => {
    remoteChanged = onChange;
    return () => {};
  },
} as unknown as Parameters<typeof registerRemoteTarget>[0]);

beforeAll(async () => {
  await useQueue.persist.rehydrate();
});

beforeEach(() => {
  remoteActive = false;
  playTracks([WYEP], 0);
  engine().updateLockScreenMetadata.mockClear();
});

test("a song goes to the OS controls with the station as its album", () => {
  announce("Bob Dylan - Gotta Serve Somebody");

  expect(shown()).toMatchObject({
    title: "Gotta Serve Somebody",
    artist: "Bob Dylan",
    albumTitle: "91.3 WYEP",
  });
});

test("the queue entry stays the station", () => {
  announce("Bob Dylan - Gotta Serve Somebody");

  expect(useQueue.getState().getCurrent()).toMatchObject({
    title: "91.3 WYEP",
    artist: "https://home.page",
  });
});

test("the station comes back when the stream stops naming a song", () => {
  announce("Bob Dylan - Gotta Serve Somebody");
  announce("");

  expect(liveSong()).toBeNull();
  expect(shown()).toMatchObject({ title: "91.3 WYEP" });
});

test.each([
  ["fails", { error: "Source error", playbackState: "idle" }],
  ["ends", { didJustFinish: true }],
])("the station comes back when the stream %s", (_, status) => {
  announce("Bob Dylan - Gotta Serve Somebody");
  engine().listeners.playbackStatusUpdate({
    playing: false,
    currentTime: 0,
    duration: 0,
    didJustFinish: false,
    ...status,
  });

  expect(liveSong()).toBeNull();
  expect(shown()).toMatchObject({ title: "91.3 WYEP" });
});

test("skipping to a station that can't play offline drops the song", () => {
  playTracks([WYEP, FIP], 0);
  announce("Bob Dylan - Gotta Serve Somebody");
  mockOnline.mockReturnValue(false);
  useQueue.getState().setCurrentIndex(1);
  mockOnline.mockReturnValue(true);

  expect(liveSong()).toBeNull();
});

test("a logo that can't be fetched isn't tried again at every song", async () => {
  playTracks([{ ...FIP, artwork: "https://radio.example/dead.png" }], 0);
  await Promise.resolve();
  await Promise.resolve();
  expect(ensureArtworkCached).toHaveBeenCalledWith(
    "https://radio.example/dead.png",
  );
  jest.mocked(ensureArtworkCached).mockClear();
  announce("Air - La Femme d'Argent", FIP.url);

  expect(ensureArtworkCached).not.toHaveBeenCalled();
  expect(shown()).toMatchObject({
    title: "La Femme d'Argent",
    artworkUrl: "file:///cache/placeholder.png",
  });
});

test("a repeated announcement pushes nothing", () => {
  announce("Bob Dylan - Gotta Serve Somebody");
  engine().updateLockScreenMetadata.mockClear();
  announce("Bob Dylan - Gotta Serve Somebody");

  expect(engine().updateLockScreenMetadata).not.toHaveBeenCalled();
});

test("changing station drops the song, and its late announcements", () => {
  announce("Bob Dylan - Gotta Serve Somebody");
  playTracks([FIP], 0);
  expect(liveSong()).toBeNull();

  announce("Simple Minds - Alive And Kicking");
  expect(liveSong()).toBeNull();

  announce("Air - La Femme d'Argent", FIP.url);
  expect(liveSong()).toMatchObject({ stationId: "fip", artist: "Air" });
});

test("a stream URL iOS percent-encoded still matches", () => {
  const url = "https://radio.example/été";
  playTracks([{ ...WYEP, id: "ete", url }], 0);
  announce("Air - Sexy Boy", encodeURI(url));

  expect(liveSong()).toMatchObject({ title: "Sexy Boy" });
});

test("a music file's own tags are ignored", () => {
  const song = { id: "s", url: "https://radio.example/s", title: "Real title" };
  playTracks([song], 0);
  announce("Wrong - Title", engine().replace.mock.lastCall[0].uri);

  expect(liveSong()).toBeNull();
});

test("casting falls back to the station", () => {
  announce("Bob Dylan - Gotta Serve Somebody");
  remoteActive = true;
  remoteChanged();

  expect(liveSong()).toBeNull();
  expect(shown()).toMatchObject({ title: "91.3 WYEP" });

  announce("Simple Minds - Alive And Kicking");
  expect(liveSong()).toBeNull();
});
