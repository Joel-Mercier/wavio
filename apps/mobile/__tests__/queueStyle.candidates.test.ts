const mockGetRandomSongs = jest.fn();
const mockGetArtist = jest.fn();
const mockGetSong = jest.fn();
const mockFindSonicPath = jest.fn();
const mockFetchSimilarSongs = jest.fn();
const mockFetchTopSongs = jest.fn();
const mockArtistPool = jest.fn();
let mockOutsideSelection = new Set<string>();
let mockHidden = new Set<string>();
let mockUnrecommended = new Set<string>();
let mockSongLists = true;

const mockWithout =
  (ids: () => Set<string>) =>
  <T extends { id: string }>(tracks: T[]) =>
    tracks.filter((track) => !ids().has(track.id));

jest.mock("@/config/queryClient", () => ({
  queryClient: {
    fetchQuery: ({ queryFn }: { queryFn: () => unknown }) => queryFn(),
  },
}));
jest.mock("@/services/backend/browsing", () => ({
  getArtist: (...args: unknown[]) => mockGetArtist(...args),
  getSong: (...args: unknown[]) => mockGetSong(...args),
  findSonicPath: (...args: unknown[]) => mockFindSonicPath(...args),
}));
jest.mock("@/services/backend/lists", () => ({
  getRandomSongs: (...args: unknown[]) => mockGetRandomSongs(...args),
}));
jest.mock("@/services/libraryContext", () => ({
  currentLibraryCapabilities: () => ({ songLists: mockSongLists }),
}));
jest.mock("@/services/mixes/artistMix", () => ({
  artistPool: (...args: unknown[]) => mockArtistPool(...args),
}));
jest.mock("@/services/selectedLibraries", () => ({
  selectedMusicFolderIds: () => ["lib-music"],
  withinSelectedLibraries: async <T extends { id: string }>(songs: T[]) =>
    mockWithout(() => mockOutsideSelection)(songs),
}));
jest.mock("@/services/similarSongs", () => ({
  fetchSimilarSongs: (...args: unknown[]) => mockFetchSimilarSongs(...args),
}));
jest.mock("@/services/topSongs", () => ({
  fetchTopSongs: (...args: unknown[]) => mockFetchTopSongs(...args),
}));
jest.mock("@/stores/hiddenTracks", () => ({
  withoutHidden: <T extends { id: string }>(tracks: T[]) =>
    mockWithout(() => mockHidden)(tracks),
  withoutUnrecommended: <T extends { id: string }>(tracks: T[]) =>
    mockWithout(() => mockUnrecommended)(tracks),
}));

import { localArtistId } from "@/services/local/keys";
import type { Child } from "@/services/openSubsonic/types";
import {
  fetchSongsBetween,
  fetchStyledSongs,
} from "@/services/queueStyle/candidates";
import type { QueueTrack } from "@/stores/queue";

const child = (id: string, extra: Partial<Child> = {}): Child =>
  ({
    id,
    title: `Song ${id}`,
    artist: `Artist ${id}`,
    artists: [{ id: `ar-${id}`, name: `Artist ${id}` }],
    albumId: `al-${id}`,
    duration: 200,
    ...extra,
  }) as Child;

const seed = {
  ...child("seed", {
    title: "Windowlicker",
    artist: "Aphex Twin",
    artists: [{ id: "ar-aphex", name: "Aphex Twin" }],
    year: 1999,
    genre: "IDM",
  }),
  url: "u",
} as unknown as QueueTrack;
const next = { ...child("next"), url: "u" } as unknown as QueueTrack;

const context = (count: number, queue: QueueTrack[] = [seed, next]) => ({
  seed,
  queue,
  at: 1,
  count,
});
const ids = (songs: Child[]) => songs.map((song) => song.id);
const many = (prefix: string, n: number, extra: Partial<Child> = {}) =>
  Array.from({ length: n }, (_, i) => child(`${prefix}${i}`, extra));

beforeEach(() => {
  jest.clearAllMocks();
  mockOutsideSelection = new Set();
  mockHidden = new Set();
  mockUnrecommended = new Set();
  mockSongLists = true;
  mockFetchSimilarSongs.mockResolvedValue([]);
  mockFetchTopSongs.mockResolvedValue([]);
  mockArtistPool.mockResolvedValue([]);
  mockGetRandomSongs.mockResolvedValue({ songs: { song: [] } });
  mockGetArtist.mockResolvedValue({ artist: undefined });
  mockGetSong.mockResolvedValue({ song: undefined });
  mockFindSonicPath.mockResolvedValue({ sonicPath: { sonicMatch: [] } });
});

describe("similar", () => {
  it("varies its pick among the ten closest", async () => {
    mockFetchSimilarSongs.mockResolvedValue(many("s", 30));
    const picked = new Set<string>();
    for (let i = 0; i < 60; i++) {
      for (const id of ids(await fetchStyledSongs("similar", context(1)))) {
        picked.add(id);
      }
    }
    expect(picked.size).toBeGreaterThan(1);
    for (const id of picked) {
      expect(Number(id.slice(1))).toBeLessThan(10);
    }
  });

  it("leaves out queued, hidden and not recommended songs", async () => {
    mockHidden = new Set(["s0"]);
    mockUnrecommended = new Set(["s1"]);
    mockFetchSimilarSongs.mockResolvedValue([child("next"), ...many("s", 3)]);
    expect(ids(await fetchStyledSongs("similar", context(3)))).toEqual(["s2"]);
  });

  it("doesn't take another release of the song playing", async () => {
    mockFetchSimilarSongs.mockResolvedValue([
      child("reissue", {
        title: "Windowlicker (Remastered)",
        artist: "Aphex Twin",
        artists: [{ id: "ar-aphex", name: "Aphex Twin" }],
      }),
      child("other"),
    ]);
    expect(ids(await fetchStyledSongs("similar", context(2)))).toEqual([
      "other",
    ]);
  });
});

describe("same artist", () => {
  it("keeps to the artist, whatever their albums hold", async () => {
    const own = { artists: [{ id: "ar-aphex", name: "Aphex Twin" }] };
    mockArtistPool.mockResolvedValue([
      child("a1", own),
      child("guest"),
      child("a2", own),
      child("elsewhere", own),
    ]);
    mockOutsideSelection = new Set(["elsewhere"]);
    const songs = await fetchStyledSongs("sameArtist", context(5));
    expect(ids(songs).sort()).toEqual(["a1", "a2"]);
  });

  it("only trusts the album artist's id when it names the same artist", async () => {
    const uncredited = { ...seed, artists: undefined, artistId: "va" };
    mockGetArtist.mockResolvedValue({ artist: { name: "Various Artists" } });
    await fetchStyledSongs("sameArtist", { ...context(1), seed: uncredited });
    expect(mockArtistPool).not.toHaveBeenCalled();
    expect(mockFetchTopSongs).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Aphex Twin" }),
    );

    mockGetArtist.mockResolvedValue({ artist: { name: "Aphex Twin" } });
    await fetchStyledSongs("sameArtist", { ...context(1), seed: uncredited });
    expect(mockArtistPool.mock.calls[0][0]).toEqual({
      id: "va",
      name: "Aphex Twin",
    });
  });

  it("goes by the name on a local compilation", async () => {
    const by = (name: string) => ({
      artist: name,
      artists: [{ id: localArtistId("various artists"), name }],
    });
    mockArtistPool.mockResolvedValue([
      child("own", by("Bicep")),
      child("withGuest", by("Bicep feat. Clara La San")),
      child("other", by("Moderat")),
    ]);
    const songs = await fetchStyledSongs("sameArtist", {
      ...context(5),
      seed: { ...child("glue", by("Bicep")), url: "u" } as QueueTrack,
    });
    expect(mockArtistPool.mock.calls[0][0]).toEqual({
      id: localArtistId("bicep"),
      name: "Bicep",
    });
    expect(ids(songs).sort()).toEqual(["own", "withGuest"]);
  });
});

describe("same decade", () => {
  it("asks for the decade in the song's genre, then any genre", async () => {
    mockGetRandomSongs
      .mockResolvedValueOnce({ songs: { song: [child("g", { year: 1995 })] } })
      .mockResolvedValueOnce({
        songs: {
          song: [child("d", { year: 1991 }), child("x", { year: 2004 })],
        },
      });
    const songs = await fetchStyledSongs("sameDecade", context(3));
    expect(ids(songs).sort()).toEqual(["d", "g"]);
    expect(mockGetRandomSongs.mock.calls[0][0]).toMatchObject({
      fromYear: 1990,
      toYear: 1999,
      genre: "IDM",
      musicFolderIds: ["lib-music"],
    });
    expect(mockGetRandomSongs.mock.calls[1][0].genre).toBeUndefined();
  });

  it("looks the year up for a track queued without one", async () => {
    mockGetSong.mockResolvedValue({ song: { year: 1984 } });
    await fetchStyledSongs("sameDecade", {
      ...context(1),
      seed: { ...seed, year: undefined },
    });
    expect(mockGetRandomSongs.mock.calls[0][0]).toMatchObject({
      fromYear: 1980,
      toYear: 1989,
    });
  });

  it("adds nothing for a song whose year nobody knows", async () => {
    await expect(
      fetchStyledSongs("sameDecade", {
        ...context(1),
        seed: { ...seed, year: undefined },
      }),
    ).resolves.toEqual([]);
    expect(mockGetRandomSongs).not.toHaveBeenCalled();
  });
});

describe("eclectic", () => {
  it("skips the closest matches and never repeats an artist", async () => {
    const same = { artists: [{ id: "ar-same", name: "Same" }] };
    mockFetchSimilarSongs.mockResolvedValue([
      ...many("close", 10),
      ...many("s", 20, same),
    ]);
    mockGetRandomSongs.mockResolvedValue({
      songs: {
        song: [child("r1"), child("byNext", { artists: next.artists })],
      },
    });
    const songs = await fetchStyledSongs("eclectic", context(10));
    expect(ids(songs).filter((id) => id.startsWith("close"))).toEqual([]);
    expect(ids(songs).filter((id) => id.startsWith("s"))).toHaveLength(1);
    expect(ids(songs)).toContain("r1");
    expect(ids(songs)).not.toContain("byNext");
  });

  it("works from random songs alone when nothing is similar", async () => {
    mockGetRandomSongs.mockResolvedValue({ songs: { song: many("r", 5) } });
    await expect(
      fetchStyledSongs("eclectic", context(2)),
    ).resolves.toHaveLength(2);
  });

  it("still finds enough when most of what it draws is one artist or too short", async () => {
    const same = { artists: [{ id: "ar-same", name: "Same" }] };
    mockGetRandomSongs.mockResolvedValue({
      songs: {
        song: [
          ...many("same", 30, same),
          ...many("short", 20, { duration: 10 }),
          ...many("r", 2),
        ],
      },
    });
    const songs = await fetchStyledSongs("eclectic", context(3));
    expect(songs).toHaveLength(3);
    expect(ids(songs)).toEqual(expect.arrayContaining(["r0", "r1"]));
  });

  it("knows a local artist under another album artist", async () => {
    const by = (albumArtist: string) => ({
      artist: "Bicep",
      artists: [{ id: localArtistId(albumArtist), name: "Bicep" }],
    });
    const atlas = child("atlas", by("bicep feat. clara la san"));
    mockGetRandomSongs.mockResolvedValue({
      songs: { song: [atlas, child("r1")] },
    });
    const glue = { ...child("glue", by("bicep")), url: "u" } as QueueTrack;
    const songs = await fetchStyledSongs("eclectic", {
      seed: glue,
      queue: [glue],
      at: 1,
      count: 3,
    });
    expect(ids(songs)).toEqual(["r1"]);
  });
});

describe("when the style finds nothing for a song", () => {
  const own = child("a1", { artists: seed.artists });

  it.each(["similar", "sameDecade", "eclectic", "path"] as const)(
    "%s plays another song by its artist",
    async (style) => {
      mockArtistPool.mockResolvedValue([own]);
      expect(ids(await fetchSongsBetween(style, context(1), next))).toEqual([
        "a1",
      ]);
    },
  );

  it("same artist plays a similar one", async () => {
    mockFetchSimilarSongs.mockResolvedValue([child("s1")]);
    expect(
      ids(await fetchSongsBetween("sameArtist", context(1), next)),
    ).toEqual(["s1"]);
  });
});

describe("path", () => {
  it("keeps the order and drops both ends", async () => {
    mockFindSonicPath.mockResolvedValue({
      sonicPath: {
        sonicMatch: ["seed", "p1", "p2", "next"].map((id) => ({
          entry: child(id),
        })),
      },
    });
    const songs = await fetchSongsBetween("path", context(2), next);
    expect(ids(songs)).toEqual(["p1", "p2"]);
    expect(mockFindSonicPath).toHaveBeenCalledWith("seed", "next", {
      count: 4,
    });
  });

  const pathOf = (...middle: string[]) => ({
    sonicPath: {
      sonicMatch: ["seed", ...middle, "next"].map((id) => ({
        entry: child(id),
      })),
    },
  });
  const queued = { ...child("q"), url: "u" } as unknown as QueueTrack;

  it("takes a longer way when the direct one is already queued", async () => {
    mockFindSonicPath
      .mockResolvedValueOnce(pathOf("q"))
      .mockResolvedValueOnce(pathOf("p1", "q", "p2", "p3"));
    const songs = await fetchSongsBetween(
      "path",
      context(1, [seed, next, queued]),
      next,
    );
    expect(ids(songs)).toEqual(["p2"]);
    expect(mockFetchSimilarSongs).not.toHaveBeenCalled();
  });

  it("spreads its picks over the longer way, in order", async () => {
    mockFindSonicPath
      .mockResolvedValueOnce(pathOf("q", "p1"))
      .mockResolvedValueOnce(
        pathOf("p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8"),
      );
    const songs = await fetchSongsBetween(
      "path",
      context(2, [seed, next, queued]),
      next,
    );
    expect(ids(songs)).toEqual(["p3", "p6"]);
  });

  it("keeps what the direct way had when the longer one has no more", async () => {
    mockFindSonicPath
      .mockResolvedValueOnce(pathOf("q", "p1"))
      .mockRejectedValueOnce(new Error("timeout"));
    const songs = await fetchSongsBetween(
      "path",
      context(2, [seed, next, queued]),
      next,
    );
    expect(ids(songs)).toEqual(["p1"]);
  });

  it("doesn't ask again when nothing links the two songs", async () => {
    await fetchSongsBetween("path", context(1), next);
    expect(mockFindSonicPath).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["finds nothing", () => {}],
    ["fails", () => mockFindSonicPath.mockRejectedValue(new Error("timeout"))],
  ])("falls back to a similar song when it %s", async (_, arrange) => {
    arrange();
    mockFetchSimilarSongs.mockResolvedValue([child("s1")]);
    expect(ids(await fetchSongsBetween("path", context(1), next))).toEqual([
      "s1",
    ]);
  });
});
