const mockGetRandomSongs = jest.fn();
const mockGetSongs = jest.fn();
const mockPlayTracks = jest.fn();
const mockRaise = jest.fn();
let mockOnline = true;
let mockDownloaded: Record<string, { id: string }> = {};
let mockHydrationListeners: (() => void)[] = [];

jest.mock("@/config/i18n", () => ({ t: (key: string) => key }));
jest.mock("@/services/backend/lists", () => ({
  getRandomSongs: (params: unknown) => mockGetRandomSongs(params),
  getSongs: (params: unknown) => mockGetSongs(params),
}));
jest.mock("@/services/libraryContext", () => ({
  currentLibrarySearchContext: () => ({ musicFolderIds: ["f1"] }),
}));
jest.mock("@/services/network", () => ({
  getIsEffectivelyOnline: () => mockOnline,
}));
jest.mock("@/services/offline/collections", () => ({
  offlineTrackToChild: (track: { id: string }) => ({ id: track.id }),
}));
jest.mock("@/services/player", () => ({
  playTracks: (...args: unknown[]) => mockPlayTracks(...args),
}));
let mockUnrecommended = new Set<string>();
jest.mock("@/stores/hiddenTracks", () => ({
  everyTrackHidden: () => false,
  withoutUnrecommended: <T extends { id: string }>(tracks: T[]) =>
    tracks.filter((track) => !mockUnrecommended.has(track.id)),
}));
jest.mock("@/stores/offline", () => ({
  __esModule: true,
  default: { getState: () => ({ downloadedTracks: mockDownloaded }) },
}));
jest.mock("@/stores/playbackNotice", () => ({
  __esModule: true,
  default: { getState: () => ({ raise: mockRaise }) },
}));
jest.mock("@/stores/queue", () => ({
  __esModule: true,
  MAX_QUEUE_TRACKS: 1000,
  default: {
    persist: {
      onFinishHydration: (cb: () => void) => {
        mockHydrationListeners.push(cb);
      },
    },
  },
}));
jest.mock("@/utils/childToTrack", () => ({
  childToTrack: (child: { id: string }) => ({ id: child.id }),
}));

import {
  libraryShuffleWindow,
  shuffleLibrary,
  shuffleLibraryWhenReady,
} from "@/services/shuffleLibrary";

const songs = (prefix: string, count: number) =>
  Array.from({ length: count }, (_, i) => ({ id: `${prefix}${i}` }));
const page = (song: { id: string }[]) => ({ songs: { song } });

beforeEach(() => {
  mockGetRandomSongs.mockReset();
  mockGetSongs.mockReset();
  mockPlayTracks.mockReset();
  mockRaise.mockReset();
  mockOnline = true;
  mockDownloaded = {};
  mockHydrationListeners = [];
  mockUnrecommended = new Set();
});

describe("libraryShuffleWindow", () => {
  it("fills the window from de-duplicated random draws in the selected folders", async () => {
    mockGetRandomSongs
      .mockResolvedValueOnce(page(songs("a", 500)))
      .mockResolvedValueOnce(page([...songs("a", 100), ...songs("b", 400)]))
      .mockResolvedValueOnce(page(songs("c", 500)));

    const window = await libraryShuffleWindow();

    expect(window).toHaveLength(1000);
    expect(new Set(window.map((s) => s.id)).size).toBe(1000);
    expect(mockGetRandomSongs).toHaveBeenCalledWith({
      size: 500,
      musicFolderIds: ["f1"],
    });
    expect(mockGetSongs).not.toHaveBeenCalled();
  });

  it("leaves out what the listener asked not to have recommended", async () => {
    mockUnrecommended = new Set(["a1"]);
    mockGetRandomSongs.mockResolvedValue(page(songs("a", 3)));

    const window = await libraryShuffleWindow();

    expect(window.map((s) => s.id)).toEqual(["a0", "a2"]);
  });

  it("stops drawing once a draw brings nothing new", async () => {
    mockGetRandomSongs.mockResolvedValue(page(songs("a", 40)));

    expect(await libraryShuffleWindow()).toHaveLength(40);
    expect(mockGetRandomSongs).toHaveBeenCalledTimes(2);
  });

  it("caps the window at the caller's limit", async () => {
    mockGetRandomSongs.mockResolvedValue(page(songs("a", 200)));

    expect(await libraryShuffleWindow({ limit: 200 })).toHaveLength(200);
    expect(mockGetRandomSongs).toHaveBeenCalledTimes(1);
    expect(mockGetRandomSongs).toHaveBeenCalledWith({
      size: 200,
      musicFolderIds: ["f1"],
    });
  });

  it("shuffles the server-order fallback itself", async () => {
    const random = jest.spyOn(Math, "random").mockReturnValue(0);
    mockGetRandomSongs.mockRejectedValue(new Error("not implemented"));
    mockGetSongs
      .mockResolvedValueOnce(page(songs("o", 5)))
      .mockResolvedValueOnce(page([]));

    const window = await libraryShuffleWindow();
    random.mockRestore();

    expect(window.map((s) => s.id).sort()).toEqual(
      ["o0", "o1", "o2", "o3", "o4"].sort(),
    );
    expect(window.map((s) => s.id)).not.toEqual(["o0", "o1", "o2", "o3", "o4"]);
  });

  it("falls back to the library in server order without random songs", async () => {
    mockGetRandomSongs.mockRejectedValue(new Error("not implemented"));
    mockGetSongs
      .mockResolvedValueOnce(page(songs("o", 500)))
      .mockResolvedValueOnce(page(songs("p", 20)))
      .mockResolvedValueOnce(page([]));

    const window = await libraryShuffleWindow();

    expect(window).toHaveLength(520);
    expect(mockGetSongs).toHaveBeenLastCalledWith({
      size: 500,
      offset: 520,
      sort: undefined,
      musicFolderIds: ["f1"],
    });
  });

  it("shuffles the downloads when the server can't be reached", async () => {
    mockOnline = false;
    mockDownloaded = { d1: { id: "d1" }, d2: { id: "d2" } };

    const window = await libraryShuffleWindow();

    expect(window.map((s) => s.id).sort()).toEqual(["d1", "d2"]);
    expect(mockGetRandomSongs).not.toHaveBeenCalled();
  });

  it("falls back to the downloads when the library request fails", async () => {
    mockGetRandomSongs.mockResolvedValue(page([]));
    mockGetSongs.mockRejectedValue(new Error("timeout"));
    mockDownloaded = { d1: { id: "d1" } };

    expect(await libraryShuffleWindow()).toEqual([{ id: "d1" }]);
  });
});

describe("shuffleLibrary", () => {
  it("plays the window shuffled, under its own source", async () => {
    mockGetRandomSongs.mockResolvedValue(page(songs("a", 3)));
    mockPlayTracks.mockReturnValue(true);

    await expect(shuffleLibrary()).resolves.toBe(true);

    expect(mockPlayTracks).toHaveBeenCalledWith(
      [{ id: "a0" }, { id: "a1" }, { id: "a2" }],
      0,
      {
        shuffleFromRandom: true,
        shuffle: true,
        source: { type: "shuffleLibrary", name: "app.home.shuffleLibrary" },
      },
    );
    expect(mockRaise).not.toHaveBeenCalled();
  });

  it("says when everything it drew is not recommended", async () => {
    mockUnrecommended = new Set(["a0", "a1"]);
    mockGetRandomSongs.mockResolvedValueOnce(page(songs("a", 2)));
    mockGetRandomSongs.mockResolvedValue(page([]));

    await expect(shuffleLibrary()).resolves.toBe(false);
    expect(mockPlayTracks).not.toHaveBeenCalled();
    expect(mockRaise).toHaveBeenCalledWith("SHUFFLE_LIBRARY_ALL_UNRECOMMENDED");
  });

  it("joins a draw already in flight instead of starting another", async () => {
    mockGetRandomSongs.mockResolvedValue(page(songs("a", 3)));
    mockPlayTracks.mockReturnValue(true);

    const first = shuffleLibrary();
    const second = shuffleLibrary();
    await Promise.all([first, second]);

    expect(second).toBe(first);
    expect(mockPlayTracks).toHaveBeenCalledTimes(1);

    await shuffleLibrary();
    expect(mockPlayTracks).toHaveBeenCalledTimes(2);
  });

  it("says so when there is nothing to play", async () => {
    mockOnline = false;

    await expect(shuffleLibrary()).resolves.toBe(false);

    expect(mockRaise).toHaveBeenCalledWith("SHUFFLE_LIBRARY_FAILED");
  });

  it("waits for the queue to rehydrate before a shortcut plays", async () => {
    mockGetRandomSongs.mockResolvedValue(page(songs("a", 1)));
    mockPlayTracks.mockReturnValue(true);

    shuffleLibraryWhenReady();
    expect(mockGetRandomSongs).not.toHaveBeenCalled();

    for (const listener of mockHydrationListeners) listener();
    await new Promise((resolve) => setImmediate(resolve));

    expect(mockPlayTracks).toHaveBeenCalledTimes(1);
  });
});
