jest.mock("@/config/storage", () => {
  const make = () => ({
    setItem: () => {},
    getItem: () => null,
    removeItem: () => {},
  });
  return {
    zustandStorage: make(),
    createScopedStorage: () => make(),
    createDynamicScopedStorage: () => make(),
    getAuthScope: () => "scope",
  };
});

jest.mock("@/stores/auth", () => ({
  useAuthBase: { getState: () => ({ serverType: "navidrome" }) },
  currentAuthScope: () => "scope",
}));

const mockGetRandomSongs = jest.fn();
jest.mock("@/services/backend/lists", () => ({
  getRandomSongs: (...args: unknown[]) => mockGetRandomSongs(...args),
}));

jest.mock("@/services/mixes/artistMix", () => ({
  MIX_TARGET: 50,
  topArtistNames: () => [],
}));

import { generateGenreMix } from "@/services/mixes/genreMix";
import useHiddenTracks from "@/stores/hiddenTracks";

const song = (id: string, genres: string[], artistId = `ar-${id}`) => ({
  id,
  title: id,
  artistId,
  artist: artistId,
  albumId: `al-${id}`,
  genre: genres[0],
  genres: genres.map((name) => ({ name })),
});

beforeEach(() => {
  useHiddenTracks.getState().clearAll();
  mockGetRandomSongs.mockReset();
});

test("a genre's own mix keeps that genre but drops other marked genres and albums", async () => {
  mockGetRandomSongs.mockResolvedValue({
    songs: {
      song: [
        song("plain", ["Christmas"]),
        song("spoken", ["Christmas", "Spoken Word"]),
        song("album", ["Christmas"]),
      ],
    },
  });
  const store = useHiddenTracks.getState();
  store.unrecommendGenre("christmas", "Christmas");
  store.unrecommendGenre("spoken word", "Spoken Word");
  store.unrecommendAlbum("al-album", { name: "Album" });

  const mix = await generateGenreMix("Christmas", { rand: () => 0.5 });

  expect(mix.tracks.map((track) => track.id)).toEqual(["plain"]);
});
