import type { Playlist } from "@/services/openSubsonic/types";
import { seededRank } from "@/utils/shuffle";
import {
  availableSortFields,
  type SortDirection,
  type SortFieldSpecs,
  type SortType,
  sortTime,
} from "@/utils/sort";

export type YourPlaylistsSortField =
  | "lastPlayed"
  | "addedAt"
  | "alphabetical"
  | "songCount"
  | "duration"
  | "random";

export type YourPlaylistsSort = SortType<YourPlaylistsSortField>;

export const DEFAULT_YOUR_PLAYLISTS_SORT: YourPlaylistsSort = "randomAsc";

export const YOUR_PLAYLISTS_SORT_FIELDS: YourPlaylistsSortField[] = [
  "lastPlayed",
  "addedAt",
  "alphabetical",
  "songCount",
  "duration",
  "random",
];

export const YOUR_PLAYLISTS_LOCKED_DIRECTIONS: Partial<
  Record<YourPlaylistsSortField, SortDirection | "none">
> = { random: "none" };

const name = (playlist: Playlist) => playlist.name;

export function yourPlaylistsSortSpecs(
  seed: number,
  lastPlayed: Record<string, number>,
): SortFieldSpecs<Playlist, YourPlaylistsSortField> {
  return {
    lastPlayed: {
      value: (playlist) => lastPlayed[playlist.id],
      tiebreakers: [name],
      always: true,
    },
    addedAt: {
      value: (playlist) => sortTime(playlist.created),
      tiebreakers: [name],
    },
    alphabetical: { value: name, always: true },
    songCount: { value: (playlist) => playlist.songCount, tiebreakers: [name] },
    duration: {
      value: (playlist) => playlist.duration,
      zeroIsEmpty: true,
      tiebreakers: [name],
    },
    random: {
      value: (playlist) => seededRank(seed, playlist.id),
      always: true,
    },
  };
}

export const availableYourPlaylistsSortFields = (
  playlists: Playlist[],
  specs: SortFieldSpecs<Playlist, YourPlaylistsSortField>,
) => availableSortFields(playlists, specs, YOUR_PLAYLISTS_SORT_FIELDS);
