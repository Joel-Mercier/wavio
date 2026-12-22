import {
  filterUnrecommended,
  type UnrecommendedIndex,
  unrecommendedCause,
  unrecommendedReason,
} from "@/services/hiddenTracks/match";

const index = (
  partial: Partial<UnrecommendedIndex> = {},
): UnrecommendedIndex => ({
  unrecommendedTracks: {},
  unrecommendedArtists: {},
  unrecommendedAlbums: {},
  unrecommendedGenres: {},
  ...partial,
});

const track = (id: string, artistId = "other") => ({
  id,
  artistId,
  artists: [{ id: artistId, name: artistId }],
});

describe("unrecommendedReason", () => {
  it("is null with nothing marked", () => {
    expect(unrecommendedReason(index(), track("t"), "navidrome")).toBeNull();
  });

  it("reports a marked track, then a marked artist", () => {
    expect(
      unrecommendedReason(
        index({ unrecommendedTracks: { t: {} } }),
        track("t"),
        "navidrome",
      ),
    ).toBe("track");
    expect(
      unrecommendedReason(
        index({ unrecommendedArtists: { A: {} } }),
        track("t", "A"),
        "navidrome",
      ),
    ).toBe("artist");
  });

  it("matches a featured artist the way a block does", () => {
    const featuring = {
      id: "t",
      artistId: "main",
      artists: [
        { id: "main", name: "Main" },
        { id: "A", name: "Guest" },
      ],
    };
    expect(
      unrecommendedReason(
        index({ unrecommendedArtists: { A: {} } }),
        featuring,
        "navidrome",
      ),
    ).toBe("artist");
  });

  it("spares the artist a mix was asked for, never a marked track", () => {
    const marked = index({
      unrecommendedTracks: { t2: {} },
      unrecommendedArtists: { A: {} },
    });
    expect(
      unrecommendedReason(marked, track("t1", "A"), "navidrome", {
        exceptArtistId: "A",
      }),
    ).toBeNull();
    expect(
      unrecommendedReason(marked, track("t2", "A"), "navidrome", {
        exceptArtistId: "A",
      }),
    ).toBe("track");
  });

  it("reports a marked album by the track's album id", () => {
    expect(
      unrecommendedReason(
        index({ unrecommendedAlbums: { al1: {} } }),
        { ...track("t"), albumId: "al1" },
        "jellyfin",
      ),
    ).toBe("album");
    expect(
      unrecommendedReason(
        index({ unrecommendedAlbums: { al1: {} } }),
        { ...track("t"), albumId: "al2" },
        "jellyfin",
      ),
    ).toBeNull();
  });

  it("matches a genre by name, ignoring case, through any of the song's genres", () => {
    const marked = index({ unrecommendedGenres: { christmas: {} } });
    expect(
      unrecommendedReason(
        marked,
        {
          ...track("t"),
          genre: "Rock",
          genres: [{ name: "Rock" }, { name: " Christmas " }],
        },
        "navidrome",
      ),
    ).toBe("genre");
    expect(
      unrecommendedReason(
        marked,
        { ...track("t"), genre: "CHRISTMAS" },
        "opensubsonic",
      ),
    ).toBe("genre");
    expect(
      unrecommendedReason(
        marked,
        { ...track("t"), genre: "Rock" },
        "navidrome",
      ),
    ).toBeNull();
  });

  it("spares the genre a mix was asked for, never another marked genre", () => {
    const marked = index({
      unrecommendedGenres: { christmas: {}, "spoken word": {} },
    });
    const christmas = { ...track("t1"), genre: "Christmas" };
    const both = {
      ...track("t2"),
      genre: "Christmas",
      genres: [{ name: "Christmas" }, { name: "Spoken Word" }],
    };
    expect(
      unrecommendedReason(marked, christmas, "navidrome", {
        exceptGenre: "christmas",
      }),
    ).toBeNull();
    expect(
      unrecommendedReason(marked, both, "navidrome", {
        exceptGenre: "Christmas",
      }),
    ).toBe("genre");
  });

  it("never applies to radio, podcast or audiobook items", () => {
    const marked = index({ unrecommendedTracks: { r: {}, p: {} } });
    expect(
      unrecommendedReason(marked, { id: "r", isRadio: true }, "navidrome"),
    ).toBeNull();
    expect(
      unrecommendedReason(marked, { id: "p", source: "podcast" }, "navidrome"),
    ).toBeNull();
  });
});

describe("filterUnrecommended", () => {
  it("returns the same array when nothing is marked", () => {
    const tracks = [track("a"), track("b")];
    expect(filterUnrecommended(tracks, index(), "navidrome")).toBe(tracks);
  });

  it("drops marked tracks and artists", () => {
    const tracks = [track("a"), track("b", "A"), track("c")];
    expect(
      filterUnrecommended(
        tracks,
        index({
          unrecommendedTracks: { c: {} },
          unrecommendedArtists: { A: {} },
        }),
        "navidrome",
      ).map((t) => t.id),
    ).toEqual(["a"]);
  });
});

describe("unrecommendedCause", () => {
  it("names the group a track is left out through", () => {
    const marked = index({
      unrecommendedArtists: { A: {} },
      unrecommendedAlbums: { al1: {} },
      unrecommendedGenres: { jazz: {} },
    });
    expect(unrecommendedCause(marked, track("t", "A"), "navidrome")).toEqual({
      kind: "artist",
      key: "A",
    });
    expect(
      unrecommendedCause(
        marked,
        { ...track("t"), albumId: "al1" },
        "navidrome",
      ),
    ).toEqual({ kind: "album", key: "al1" });
    expect(
      unrecommendedCause(marked, { ...track("t"), genre: "Jazz" }, "navidrome"),
    ).toEqual({ kind: "genre", key: "jazz" });
  });

  it("is null for a song marked on its own", () => {
    const marked = index({
      unrecommendedTracks: { t: {} },
      unrecommendedArtists: { A: {} },
    });
    expect(unrecommendedCause(marked, track("t", "A"), "navidrome")).toBeNull();
  });
});
