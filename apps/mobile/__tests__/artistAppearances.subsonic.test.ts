const mockSearch3 = jest.fn();
const mockGet = jest.fn();

jest.mock("@/config/storage", () => {
  const make = () => ({
    setItem: () => {},
    getItem: () => null,
    removeItem: () => {},
  });
  return {
    storage: { set: () => {}, getString: () => null, remove: () => {} },
    zustandStorage: make(),
    createScopedStorage: () => make(),
    createDynamicScopedStorage: () => make(),
  };
});

jest.mock("@/stores/auth", () => ({
  useAuthBase: { getState: () => ({ serverType: "navidrome" }) },
}));

jest.mock("@/services/openSubsonic/index", () => ({
  __esModule: true,
  default: { get: (...args: unknown[]) => mockGet(...args) },
  subsonicRequest: jest.fn(),
  folderScopedRequest: jest.fn(),
  isSubsonicDataNotFound: () => false,
  okEnvelope: (payload: object) => ({ status: "ok", ...payload }),
}));

jest.mock("@/services/openSubsonic/searching", () => ({
  search3: (...args: unknown[]) => mockSearch3(...args),
}));

jest.mock("@/config/i18n", () => ({
  __esModule: true,
  default: { t: (key: string) => key },
}));

import { getArtistAppearances } from "@/services/openSubsonic/browsing";

const ME = "me";
const me = { id: ME, name: "Me" };
const various = { id: "va", name: "Various Artists" };
const other = { id: "other", name: "Other" };

const stubSongs = (song: object[]) =>
  mockSearch3.mockResolvedValue({ searchResult3: { song } });
const stubOwnAlbums = (albumIds: string[] | null) =>
  mockGet.mockResolvedValue({
    data: {
      "subsonic-response": albumIds
        ? { status: "ok", artist: { album: albumIds.map((id) => ({ id })) } }
        : { status: "failed" },
    },
  });

const albumIds = async () =>
  (await getArtistAppearances(ME, { name: "Me" })).artistAppearances.album.map(
    (album) => album.id,
  );

beforeEach(() => {
  mockSearch3.mockReset();
  mockGet.mockReset();
});

describe("subsonic getArtistAppearances", () => {
  it("lists a compilation where the artist is the main track artist", async () => {
    stubOwnAlbums(["own"]);
    stubSongs([
      {
        albumId: "comp",
        artistId: ME,
        artists: [me],
        albumArtists: [various],
      },
    ]);
    expect(await albumIds()).toEqual(["comp"]);
  });

  it("lists a guest credit and leaves out the artist's own albums", async () => {
    stubOwnAlbums(["own"]);
    stubSongs([
      { albumId: "own", artistId: ME, artists: [me], albumArtists: [me] },
      {
        albumId: "guest",
        artistId: "other",
        artists: [other, me],
        albumArtists: [other],
      },
      {
        albumId: "unrelated",
        artistId: "other",
        artists: [other],
        albumArtists: [other],
      },
    ]);
    expect(await albumIds()).toEqual(["guest"]);
  });

  it("falls back to the song's album artists without the discography", async () => {
    stubOwnAlbums(null);
    stubSongs([
      { albumId: "own", artistId: ME, artists: [me], albumArtists: [me] },
      { albumId: "comp", artistId: ME, artists: [me], albumArtists: [various] },
      { albumId: "unknown", artistId: ME },
    ]);
    expect(await albumIds()).toEqual(["comp"]);
  });

  it("goes by artistId on a server that sends no artists list", async () => {
    stubOwnAlbums(["own"]);
    stubSongs([
      { albumId: "own", artistId: ME },
      { albumId: "comp", artistId: ME },
      { albumId: "unrelated", artistId: "other" },
    ]);
    expect(await albumIds()).toEqual(["comp"]);
  });
});
