// Endless playback falls back to the seed artist's top songs when similarity
// returns nothing. Which artist that is matters: `artistId` on a track is the
// *album* artist, so a compilation track would extend with the compilation's
// bucket instead of the artist actually playing.
const mockFetchSimilarSongs = jest.fn();
const mockFetchTopSongs = jest.fn();
let mockQueue: { id: string }[] = [];

jest.mock("@/services/similarSongs", () => ({
  fetchSimilarSongs: (...args: unknown[]) => mockFetchSimilarSongs(...args),
}));

jest.mock("@/services/topSongs", () => ({
  fetchTopSongs: (...args: unknown[]) => mockFetchTopSongs(...args),
}));

let mockOutsideSelection = new Set<string>();
jest.mock("@/services/selectedLibraries", () => ({
  selectedMusicFolderIds: () => ["lib-music"],
  withinSelectedLibraries: async (songs: { id: string }[]) =>
    songs.filter((song) => !mockOutsideSelection.has(song.id)),
}));

let mockUnrecommended = new Set<string>();
jest.mock("@/stores/hiddenTracks", () => ({
  withoutHidden: <T>(tracks: T[]) => tracks,
  withoutUnrecommended: <T extends { id: string }>(tracks: T[]) =>
    tracks.filter((track) => !mockUnrecommended.has(track.id)),
}));
jest.mock("@/stores/queue", () => ({
  __esModule: true,
  default: { getState: () => ({ queue: mockQueue }) },
}));

jest.mock("@/services/errorReporting", () => ({ reportError: jest.fn() }));
const mockFetchStyledSongs = jest.fn();
let mockStyle: string | null = null;
jest.mock("@/services/queueStyle/candidates", () => ({
  fetchStyledSongs: (...args: unknown[]) => mockFetchStyledSongs(...args),
}));
jest.mock("@/services/queueStyle/current", () => ({
  currentQueueStyle: () => mockStyle,
}));

jest.mock("@/utils/childToTrack", () => ({
  childToTrack: (child: { id: string }) => child,
}));

import { fetchEndlessExtension } from "@/services/endlessRadio";
import type { QueueTrack } from "@/stores/queue";

const seed = (overrides: Partial<QueueTrack>) =>
  ({
    id: "t1",
    url: "http://x/t1",
    title: "Windowlicker",
    artist: "Aphex Twin",
    album: "Various Hits",
    ...overrides,
  }) as QueueTrack;

beforeEach(() => {
  mockFetchSimilarSongs.mockReset().mockResolvedValue([]);
  mockFetchTopSongs.mockReset().mockResolvedValue([]);
  mockQueue = [];
  mockOutsideSelection = new Set();
  mockUnrecommended = new Set();
  mockStyle = null;
  mockFetchStyledSongs.mockReset().mockResolvedValue([]);
});

describe("fetchEndlessExtension with a queue style", () => {
  it.each([null, "similar", "path"])(
    "keeps extending with similar songs when the style is %s",
    async (style) => {
      mockStyle = style;
      mockFetchSimilarSongs.mockResolvedValue([{ id: "s1" }]);

      await expect(fetchEndlessExtension(seed({}))).resolves.toEqual([
        { id: "s1", autoQueued: true },
      ]);
      expect(mockFetchStyledSongs).not.toHaveBeenCalled();
    },
  );

  it("extends in the style picked", async () => {
    mockStyle = "sameDecade";
    mockQueue = [{ id: "t1" }];
    mockFetchStyledSongs.mockResolvedValue([{ id: "d1" }]);

    await expect(fetchEndlessExtension(seed({}))).resolves.toEqual([
      { id: "d1", autoQueued: true, pickedStyle: "sameDecade" },
    ]);
    expect(mockFetchStyledSongs).toHaveBeenCalledWith(
      "sameDecade",
      expect.objectContaining({ queue: mockQueue, at: 1 }),
    );
    expect(mockFetchSimilarSongs).not.toHaveBeenCalled();
  });

  it.each([
    ["has nothing left", () => mockFetchStyledSongs.mockResolvedValue([])],
    ["fails", () => mockFetchStyledSongs.mockRejectedValue(new Error("x"))],
  ])("falls back to similar songs when the style %s", async (_, arrange) => {
    mockStyle = "sameArtist";
    arrange();
    mockFetchSimilarSongs.mockResolvedValue([{ id: "s1" }]);

    await expect(fetchEndlessExtension(seed({}))).resolves.toEqual([
      { id: "s1", autoQueued: true, pickedStyle: "sameArtist" },
    ]);
  });

  it("starts over in a style picked while it was loading", async () => {
    mockFetchSimilarSongs.mockImplementationOnce(async () => {
      mockStyle = "sameDecade";
      return [{ id: "s1" }];
    });
    mockFetchStyledSongs.mockResolvedValue([{ id: "d1" }]);

    await expect(fetchEndlessExtension(seed({}))).resolves.toEqual([
      { id: "d1", autoQueued: true, pickedStyle: "sameDecade" },
    ]);
  });
});

describe("fetchEndlessExtension", () => {
  it("seeds top songs from the track artist, not the album artist", async () => {
    await fetchEndlessExtension(
      seed({
        artistId: "va-compilation",
        artists: [{ id: "ar-aphex", name: "Aphex Twin" }],
      }),
    );

    expect(mockFetchTopSongs).toHaveBeenCalledWith(
      expect.objectContaining({ id: "ar-aphex", name: "Aphex Twin" }),
    );
  });

  it("sends no id when only the album artist's is known", async () => {
    await fetchEndlessExtension(seed({ artistId: "va-compilation" }));

    expect(mockFetchTopSongs).toHaveBeenCalledWith(
      expect.objectContaining({ id: undefined, name: "Aphex Twin" }),
    );
  });

  it("does not fall back to top songs when similarity found songs", async () => {
    mockFetchSimilarSongs.mockResolvedValue([{ id: "s1" }]);

    await expect(
      fetchEndlessExtension(seed({ artistId: "ar-1" })),
    ).resolves.toEqual([{ id: "s1", autoQueued: true }]);
    expect(mockFetchTopSongs).not.toHaveBeenCalled();
  });

  it("skips tracks already in the queue", async () => {
    mockQueue = [{ id: "s1" }];
    mockFetchSimilarSongs.mockResolvedValue([{ id: "s1" }, { id: "s2" }]);

    await expect(fetchEndlessExtension(seed({}))).resolves.toEqual([
      { id: "s2", autoQueued: true },
    ]);
  });

  it("marks what it appends as chosen by the app, not the listener", async () => {
    // Last.fm's track.scrobble defaults chosenByUser to 1, so an unmarked
    // endless-radio play would tell Last.fm the listener picked it and skew
    // their recommendations. services/lastFm/payload.ts reads this flag.
    mockFetchSimilarSongs.mockResolvedValue([{ id: "s1" }, { id: "s2" }]);

    const tracks = await fetchEndlessExtension(seed({}));
    expect(tracks).toHaveLength(2);
    expect(tracks.every((t) => t.autoQueued === true)).toBe(true);
  });

  it("returns nothing when the seed has no artist at all", async () => {
    await expect(fetchEndlessExtension(seed({ artist: "" }))).resolves.toEqual(
      [],
    );
    expect(mockFetchTopSongs).not.toHaveBeenCalled();
  });

  it("leaves out what the listener asked not to have recommended", async () => {
    mockUnrecommended = new Set(["s2"]);
    mockFetchSimilarSongs.mockResolvedValue([{ id: "s1" }, { id: "s2" }]);

    await expect(fetchEndlessExtension(seed({}))).resolves.toEqual([
      { id: "s1", autoQueued: true },
    ]);
  });

  it("falls back to top songs when every similar song is filtered out", async () => {
    mockUnrecommended = new Set(["s1", "s2"]);
    mockQueue = [{ id: "s3" }];
    mockFetchSimilarSongs.mockResolvedValue([
      { id: "s1" },
      { id: "s2" },
      { id: "s3" },
    ]);
    mockFetchTopSongs.mockResolvedValue([{ id: "hit" }]);

    await expect(
      fetchEndlessExtension(seed({ artistId: "ar-1" })),
    ).resolves.toEqual([{ id: "hit", autoQueued: true }]);
  });

  it("keeps the top-songs fallback inside the selected libraries", async () => {
    mockOutsideSelection = new Set(["xmas"]);
    mockFetchTopSongs.mockResolvedValue([{ id: "hit" }, { id: "xmas" }]);

    await expect(
      fetchEndlessExtension(seed({ artistId: "ar-1" })),
    ).resolves.toEqual([{ id: "hit", autoQueued: true }]);
  });
});

describe("tracks kept around the extension", () => {
  it("only leaves out the tracks that stay, so upcoming ones being replaced can come back", async () => {
    mockQueue = [{ id: "t1" }, { id: "up1" }, { id: "up2" }];
    mockFetchSimilarSongs.mockResolvedValue([]);
    mockFetchTopSongs.mockResolvedValue([{ id: "up1" }, { id: "t1" }]);

    const extras = await fetchEndlessExtension(seed({}), {
      kept: [{ id: "t1" } as QueueTrack],
    });

    expect(extras.map((track) => track.id)).toEqual(["up1"]);
  });
});
