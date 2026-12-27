import {
  DEFAULT_SONG_SORT,
  downloadedSongSortFields,
  OFFLINE_SONG_SORT_FIELDS,
  SONG_SORT_FIELDS,
  songSortFields,
  songSortParam,
} from "@/utils/songSort";

describe("songSortFields", () => {
  // The whole-library browse is paginated, so its order has to come from the
  // backend. Where the `songListSorting` capability is off, offering the
  // control would sort the fetched pages and then append unsorted rows behind
  // them.
  it("offers nothing where the backend can't sort the browse", () => {
    expect(
      songSortFields({ songListSorting: false, songAlbumArtist: true }),
    ).toEqual([]);
  });

  it("offers every field where it can", () => {
    expect(
      songSortFields({ songListSorting: true, songAlbumArtist: true }),
    ).toEqual(SONG_SORT_FIELDS);
  });

  // Jellyfin fills a song's artist from AlbumArtist, so that sort would
  // duplicate the artist one.
  it("drops the album-artist sort where it would repeat the artist one", () => {
    expect(
      songSortFields({ songListSorting: true, songAlbumArtist: false }),
    ).toEqual(SONG_SORT_FIELDS.filter((field) => field !== "albumArtist"));
  });
});

describe("songSortParam", () => {
  // The default has to reach the backends (and the query key) as undefined, so
  // an unsorted browse makes exactly the request it made before sorting existed.
  it("is undefined for the backend's own order", () => {
    expect(songSortParam(DEFAULT_SONG_SORT)).toBeUndefined();
    expect(songSortParam("defaultDesc")).toBeUndefined();
    expect(songSortParam("albumDesc")).toBe("albumDesc");
  });
});

describe("OFFLINE_SONG_SORT_FIELDS", () => {
  // A downloaded track carries no library-added date, so that one option can't
  // be honoured client-side.
  it("drops addedAt and keeps the rest", () => {
    expect(OFFLINE_SONG_SORT_FIELDS).toEqual(
      SONG_SORT_FIELDS.filter((field) => field !== "addedAt"),
    );
  });
});

describe("downloadedSongSortFields", () => {
  it("offers every offline sort", () => {
    expect(downloadedSongSortFields({ songAlbumArtist: true })).toEqual(
      OFFLINE_SONG_SORT_FIELDS,
    );
  });

  it("drops the album-artist sort where it would repeat the artist one", () => {
    expect(downloadedSongSortFields({ songAlbumArtist: false })).toEqual(
      OFFLINE_SONG_SORT_FIELDS.filter((field) => field !== "albumArtist"),
    );
  });
});
