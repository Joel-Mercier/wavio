jest.mock("@/config/queryClient", () => ({
  queryClient: { fetchQuery: jest.fn(), invalidateQueries: jest.fn() },
}));
jest.mock("@/services/backend/browsing", () => ({
  getArtist: jest.fn(),
  getArtistSongs: jest.fn(),
}));
jest.mock("@/services/listenBrainz/popularity", () => ({
  ...jest.requireActual("@/services/listenBrainz/popularity"),
  getArtistTopRecordings: jest.fn(),
  getRecordingCredits: jest.fn(),
}));
jest.mock("@/services/errorReporting", () => ({ reportError: jest.fn() }));
jest.mock("@/stores/listenBrainz", () => ({
  LISTENBRAINZ_DEFAULT_BASE_URL: "https://api.listenbrainz.org",
  useListenBrainzBase: { getState: () => ({}) },
}));
jest.mock("@/config/storage", () => ({ getNoBackupStorage: jest.fn() }));
jest.mock("@/services/listenBrainz", () => ({ __esModule: true, default: {} }));

import { queryClient } from "@/config/queryClient";
import { getArtistSongs } from "@/services/backend/browsing";
import { reportError } from "@/services/errorReporting";
import {
  getArtistTopRecordings,
  getRecordingCredits,
  type RankedRecording,
  recordingTitleKey,
} from "@/services/listenBrainz/popularity";
import type { Child } from "@/services/openSubsonic/types";
import {
  orderByPopularity,
  pickArtistMbid,
  rankTopSongsByPopularity,
} from "@/services/topSongsPopularity";

const mbid = (n: number) =>
  `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;

const song = (id: string, overrides: Partial<Child> = {}): Child => ({
  id,
  isDir: false,
  title: id,
  artist: "Radiohead",
  displayAlbumArtist: "Radiohead",
  ...overrides,
});

const ranking = (...titles: string[]): RankedRecording[] =>
  titles.map((title, i) => ({
    mbid: mbid(i + 1),
    titleKey: recordingTitleKey(title),
  }));

const ids = (songs: Child[] | null) => songs?.map((s) => s.id);

describe("recordingTitleKey", () => {
  it.each([
    ["Creep", "creep"],
    ["Creep (Remastered 2009)", "creep"],
    ["Creep [2009 Remaster]", "creep"],
    ["Creep - Remastered 2009", "creep"],
    ["Creep - 2009 Remaster", "creep"],
    ["Café Society", "cafe society"],
  ])("normalizes %s", (input, expected) => {
    expect(recordingTitleKey(input)).toBe(expected);
  });

  it("keeps live and acoustic versions apart from the studio one", () => {
    expect(recordingTitleKey("Creep (Live)")).not.toBe("creep");
    expect(recordingTitleKey("Creep - Acoustic")).not.toBe("creep");
  });
});

describe("orderByPopularity", () => {
  const top = ranking("Karma Police", "Creep", "No Surprises");

  it("orders matches by rank, MBID first", () => {
    const songs = [
      song("a", { title: "No Surprises", musicBrainzId: mbid(3) }),
      song("b", { title: "Karma Police", musicBrainzId: mbid(1) }),
      song("c", { title: "Creep", musicBrainzId: mbid(2) }),
    ];

    expect(
      ids(orderByPopularity(songs, top, { artistName: "Radiohead" })),
    ).toEqual(["b", "c", "a"]);
  });

  it("matches an untagged song by title", () => {
    const songs = [
      song("untagged", { title: "Creep (Remastered 2009)" }),
      song("tagged", { title: "No Surprises", musicBrainzId: mbid(3) }),
    ];

    expect(
      ids(orderByPopularity(songs, top, { artistName: "Radiohead" })),
    ).toEqual(["untagged", "tagged"]);
  });

  it("matches MBIDs case-insensitively", () => {
    const songs = [
      song("upper", { title: "x", musicBrainzId: mbid(2).toUpperCase() }),
    ];

    expect(
      ids(orderByPopularity(songs, top, { artistName: "Radiohead" })),
    ).toEqual(["upper"]);
  });

  it("keeps one copy per song, preferring the artist's own album", () => {
    const songs = [
      song("compilation", {
        title: "Creep",
        musicBrainzId: mbid(2),
        displayAlbumArtist: "Various Artists",
        playCount: 50,
      }),
      song("studio", { title: "Creep", musicBrainzId: mbid(2), year: 1993 }),
      song("best-of", { title: "Creep", musicBrainzId: mbid(2), year: 2008 }),
    ];

    expect(
      ids(orderByPopularity(songs, top, { artistName: "Radiohead" })),
    ).toEqual(["studio"]);
  });

  it("prefers the exact recording over a title match of the same song", () => {
    const songs = [
      song("title-only", { title: "Creep", playCount: 99 }),
      song("exact", { title: "Creep", musicBrainzId: mbid(2) }),
    ];

    expect(
      ids(orderByPopularity(songs, top, { artistName: "Radiohead" })),
    ).toEqual(["exact"]);
  });

  it("fills up with the rest by play count, then library order", () => {
    const songs = [
      song("ranked", { title: "Creep", musicBrainzId: mbid(2) }),
      song("unplayed-1", { title: "Airbag" }),
      song("played", { title: "Lucky", playCount: 4 }),
      song("unplayed-2", { title: "Let Down" }),
    ];

    expect(
      ids(orderByPopularity(songs, top, { artistName: "Radiohead" })),
    ).toEqual(["ranked", "played", "unplayed-1", "unplayed-2"]);
  });

  it("does not repeat a ranked song in the fill", () => {
    const songs = [
      song("studio", { title: "Creep", musicBrainzId: mbid(2) }),
      song("other-copy", { title: "Creep", musicBrainzId: mbid(99) }),
    ];

    expect(
      ids(orderByPopularity(songs, top, { artistName: "Radiohead" })),
    ).toEqual(["studio"]);
  });

  it("stops at count", () => {
    const songs = [
      song("a", { title: "Karma Police", musicBrainzId: mbid(1) }),
      song("b", { title: "Creep", musicBrainzId: mbid(2) }),
      song("c", { title: "Lucky", playCount: 9 }),
    ];

    expect(
      ids(orderByPopularity(songs, top, { artistName: "Radiohead", count: 2 })),
    ).toEqual(["a", "b"]);
  });

  it("is null when nothing matches, so the server order stays", () => {
    expect(
      orderByPopularity([song("a", { title: "Lucky" })], top, {
        artistName: "Radiohead",
      }),
    ).toBeNull();
  });
});

describe("pickArtistMbid", () => {
  const radiohead = { mbid: mbid(1), name: "Radiohead" };
  const guest = { mbid: mbid(2), name: "Guest" };

  it("prefers the credit named like the artist", () => {
    expect(pickArtistMbid([[guest, radiohead], [radiohead]], "radiohead")).toBe(
      radiohead.mbid,
    );
  });

  it("takes the only artist credited on every recording", () => {
    expect(
      pickArtistMbid([[radiohead, guest], [radiohead]], "Some Other Spelling"),
    ).toBe(radiohead.mbid);
  });

  it("refuses to guess between artists credited everywhere", () => {
    expect(
      pickArtistMbid(
        [
          [radiohead, guest],
          [radiohead, guest],
        ],
        "Duo",
      ),
    ).toBeNull();
  });

  it("is null without credits", () => {
    expect(pickArtistMbid([[], []], "Radiohead")).toBeNull();
  });
});

describe("rankTopSongsByPopularity", () => {
  const fetchQuery = queryClient.fetchQuery as jest.Mock;
  const artistSongs = getArtistSongs as jest.Mock;
  const topRecordings = getArtistTopRecordings as jest.Mock;
  const credits = getRecordingCredits as jest.Mock;

  const songs = [
    song("lucky", { title: "Lucky", musicBrainzId: mbid(9), playCount: 3 }),
    song("creep", { title: "Creep", musicBrainzId: mbid(2) }),
  ];

  beforeEach(() => {
    jest.clearAllMocks();
    fetchQuery.mockResolvedValue({
      artist: { id: "ar-1", name: "Radiohead", musicBrainzId: mbid(100) },
    });
    artistSongs.mockResolvedValue({ artistSongs: { song: songs } });
    topRecordings.mockResolvedValue(ranking("Karma Police", "Creep"));
    credits.mockResolvedValue(new Map());
  });

  it("ranks the artist's songs by the artist MBID", async () => {
    await expect(
      rankTopSongsByPopularity({ id: "ar-1", count: 10, mode: "fetch" }),
    ).resolves.toEqual([songs[1], songs[0]]);
    expect(topRecordings).toHaveBeenCalledWith(mbid(100), {
      allowFetch: true,
    });
  });

  it("pages through the artist's songs", async () => {
    artistSongs
      .mockResolvedValueOnce({
        artistSongs: { song: [songs[0]] },
        nextCursor: 1,
      })
      .mockResolvedValueOnce({ artistSongs: { song: [songs[1]] } });

    await expect(
      rankTopSongsByPopularity({ id: "ar-1", mode: "fetch" }),
    ).resolves.toEqual([songs[1], songs[0]]);
    expect(artistSongs).toHaveBeenCalledTimes(2);
  });

  it("derives the artist MBID from recordings when the server has none", async () => {
    fetchQuery.mockResolvedValue({ artist: { id: "ar-1", name: "Radiohead" } });
    credits.mockResolvedValue(
      new Map([
        [mbid(2), [{ mbid: mbid(100), name: "Radiohead" }]],
        [mbid(9), [{ mbid: mbid(100), name: "Radiohead" }]],
      ]),
    );

    await expect(
      rankTopSongsByPopularity({ id: "ar-1", mode: "fetch" }),
    ).resolves.toEqual([songs[1], songs[0]]);
    expect(credits).toHaveBeenCalledWith([mbid(2), mbid(9)]);
    expect(topRecordings).toHaveBeenCalledWith(mbid(100), {
      allowFetch: true,
    });
  });

  it("is null when the MBID can't be derived", async () => {
    fetchQuery.mockResolvedValue({ artist: { id: "ar-1", name: "Radiohead" } });

    await expect(
      rankTopSongsByPopularity({ id: "ar-1", mode: "fetch" }),
    ).resolves.toBeNull();
    expect(topRecordings).not.toHaveBeenCalled();
  });

  it.each([
    ["no ranking", null],
    ["an empty ranking", []],
  ])("is null on %s", async (_label, result) => {
    topRecordings.mockResolvedValue(result);

    await expect(
      rankTopSongsByPopularity({ id: "ar-1", mode: "fetch" }),
    ).resolves.toBeNull();
  });

  it("is null, never a throw, when the server fails", async () => {
    artistSongs.mockRejectedValue(new Error("boom"));

    await expect(
      rankTopSongsByPopularity({ id: "ar-1", mode: "fetch" }),
    ).resolves.toBeNull();
    expect(reportError).toHaveBeenCalled();
  });

  describe("cache-only", () => {
    it("reads the cache without listing songs when it has nothing", async () => {
      topRecordings.mockResolvedValue(null);

      await expect(
        rankTopSongsByPopularity({ id: "ar-1", mode: "cachedOnly" }),
      ).resolves.toBeNull();
      expect(topRecordings).toHaveBeenCalledWith(mbid(100), {
        allowFetch: false,
      });
      expect(artistSongs).not.toHaveBeenCalled();
    });

    it("uses a cached ranking", async () => {
      await expect(
        rankTopSongsByPopularity({ id: "ar-1", mode: "cachedOnly" }),
      ).resolves.toEqual([songs[1], songs[0]]);
    });

    it("reads only the first page of songs", async () => {
      artistSongs.mockResolvedValue({
        artistSongs: { song: songs },
        nextCursor: 2,
      });

      await expect(
        rankTopSongsByPopularity({ id: "ar-1", mode: "cachedOnly" }),
      ).resolves.toEqual([songs[1], songs[0]]);
      expect(artistSongs).toHaveBeenCalledTimes(1);
    });

    it("never derives an MBID", async () => {
      fetchQuery.mockResolvedValue({
        artist: { id: "ar-1", name: "Radiohead" },
      });

      await expect(
        rankTopSongsByPopularity({ id: "ar-1", mode: "cachedOnly" }),
      ).resolves.toBeNull();
      expect(credits).not.toHaveBeenCalled();
      expect(artistSongs).not.toHaveBeenCalled();
    });
  });

  it("gives up after its time budget", async () => {
    jest.useFakeTimers();
    try {
      topRecordings.mockReturnValue(new Promise(() => {}));
      const result = rankTopSongsByPopularity({ id: "ar-1", mode: "fetch" });
      await jest.advanceTimersByTimeAsync(6000);
      await expect(result).resolves.toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  it("takes a caller's shorter budget", async () => {
    jest.useFakeTimers();
    try {
      topRecordings.mockReturnValue(new Promise(() => {}));
      const result = rankTopSongsByPopularity({
        id: "ar-1",
        mode: "fetch",
        budgetMs: 3000,
      });
      await jest.advanceTimersByTimeAsync(3000);
      await expect(result).resolves.toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  it("refreshes the artist's top songs when a late ranking lands", async () => {
    const invalidate = queryClient.invalidateQueries as jest.Mock;
    jest.useFakeTimers();
    try {
      let land: (value: RankedRecording[]) => void = () => {};
      topRecordings.mockReturnValue(
        new Promise((resolve) => {
          land = resolve;
        }),
      );
      const result = rankTopSongsByPopularity({ id: "ar-1", mode: "fetch" });
      await jest.advanceTimersByTimeAsync(6000);
      await expect(result).resolves.toBeNull();
      expect(invalidate).not.toHaveBeenCalled();

      land(ranking("Creep"));
      await jest.advanceTimersByTimeAsync(0);
      expect(invalidate).toHaveBeenCalledTimes(1);
      const { predicate } = invalidate.mock.calls[0][0];
      expect(
        predicate({ queryKey: ["topSongs", { id: "ar-1", count: 50 }] }),
      ).toBe(true);
      expect(predicate({ queryKey: ["topSongs", { id: "ar-2" }] })).toBe(false);
      expect(predicate({ queryKey: ["topSongs", "Radiohead", {}] })).toBe(
        false,
      );

      // The refetch takes the late result instead of ranking (and missing the
      // budget) again.
      topRecordings.mockClear();
      artistSongs.mockClear();
      await expect(
        rankTopSongsByPopularity({ id: "ar-1", mode: "fetch" }),
      ).resolves.toEqual([songs[1], songs[0]]);
      expect(topRecordings).not.toHaveBeenCalled();
      expect(artistSongs).not.toHaveBeenCalled();
      expect(invalidate).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it("leaves top songs alone when the ranking makes its budget", async () => {
    await rankTopSongsByPopularity({ id: "ar-1", mode: "fetch" });
    await new Promise((resolve) => setImmediate(resolve));
    expect(queryClient.invalidateQueries).not.toHaveBeenCalled();
  });
});
