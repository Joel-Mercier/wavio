import type { Playlist } from "@/services/openSubsonic/types";
import { sortItems } from "@/utils/sort";
import {
  availableYourPlaylistsSortFields,
  yourPlaylistsSortSpecs,
} from "@/utils/yourPlaylistsSort";

const playlist = (id: string, extra: Partial<Playlist> = {}): Playlist =>
  ({
    id,
    name: id,
    songCount: 0,
    duration: 0,
    created: "2026-01-01T00:00:00Z",
    changed: "2026-01-01T00:00:00Z",
    ...extra,
  }) as unknown as Playlist;

const ids = (playlists: Playlist[]) => playlists.map((p) => p.id);

describe("yourPlaylistsSortSpecs", () => {
  const playlists = [playlist("a"), playlist("b"), playlist("c")];

  it("puts the most recently played first, never-played last", () => {
    const specs = yourPlaylistsSortSpecs(1, { a: 10, c: 30 });
    expect(ids(sortItems(playlists, "lastPlayedDesc", specs))).toEqual([
      "c",
      "a",
      "b",
    ]);
    expect(ids(sortItems(playlists, "lastPlayedAsc", specs))).toEqual([
      "a",
      "c",
      "b",
    ]);
  });

  it("offers recently played before anything was played", () => {
    const specs = yourPlaylistsSortSpecs(1, {});
    expect(availableYourPlaylistsSortFields(playlists, specs)).toContain(
      "lastPlayed",
    );
  });

  it("hides duration when no playlist reports one", () => {
    const specs = yourPlaylistsSortSpecs(1, {});
    expect(availableYourPlaylistsSortFields(playlists, specs)).not.toContain(
      "duration",
    );
  });

  it("keeps the random order for a given seed", () => {
    const first = ids(
      sortItems(playlists, "randomAsc", yourPlaylistsSortSpecs(7, {})),
    );
    const again = ids(
      sortItems(playlists, "randomAsc", yourPlaylistsSortSpecs(7, {})),
    );
    expect(again).toEqual(first);
  });
});
