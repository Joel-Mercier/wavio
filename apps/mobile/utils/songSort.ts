import type { BackendCapabilities } from "@/services/backend/capabilities";
import type { Child } from "@/services/openSubsonic/types";
import {
  parseSortType,
  type SortFieldSpecs,
  type SortType,
} from "@/utils/sort";
import { TRACK_SORT_SPECS } from "@/utils/trackSort";

// Sorting for the whole-library track browse (components/library/AllTracksScreen).
// Unlike every other sorted list in the app, this one is paginated: only the
// fetched pages are in memory, so a client-side sort would order the first page
// and then append unsorted rows behind it. The order therefore has to be pushed
// into the backend call, which is why this field set is its own thing rather
// than utils/trackSort's: it lists only what all three sortable backends can
// order by server-side.

export type SongSortField =
  // The backend's own order — what the browse did before it could sort.
  | "default"
  | "addedAt"
  | "alphabetical"
  | "artist"
  | "albumArtist"
  | "album"
  | "year"
  | "duration"
  | "playCount";

export type SongSortType = SortType<SongSortField>;

export const DEFAULT_SONG_SORT: SongSortType = "defaultAsc";

// Sheet row order.
export const SONG_SORT_FIELDS: SongSortField[] = [
  "default",
  "addedAt",
  "alphabetical",
  "artist",
  "albumArtist",
  "album",
  "year",
  "duration",
  "playCount",
];

// Which backends can order the whole library at all is the `songListSorting`
// capability. Where it's off — plain OpenSubsonic, whose browse is an
// empty-query search3 with no sort parameter, or Navidrome without its native
// API — sorting would mean crawling the whole library client-side first, so
// the control is hidden instead (same call as the `mostPlayedTracks`
// capability).
export function songSortFields(
  capabilities: Pick<
    BackendCapabilities,
    "songAlbumArtist" | "songListSorting"
  >,
): SongSortField[] {
  if (!capabilities.songListSorting) return [];
  return SONG_SORT_FIELDS.filter(
    (field) => field !== "albumArtist" || capabilities.songAlbumArtist,
  );
}

// What the services receive: `undefined` for the backend's own order, so both
// the request and the react-query key stay exactly what they were before
// sorting existed (JSON.stringify drops undefined values).
export function songSortParam(sort: SongSortType): SongSortType | undefined {
  return parseSortType(sort).field === "default" ? undefined : sort;
}

// The offline fallback holds every downloaded track in one array, so there it
// sorts client-side off the same field names (utils/sort.ts). `addedAt` is
// missing on purpose: a downloaded track carries no library-added date, and
// `default` is the array's incoming (alphabetical) order.
export const OFFLINE_SONG_SORT_FIELDS: SongSortField[] =
  SONG_SORT_FIELDS.filter((field) => field !== "addedAt");

// The downloaded tracks view never asks the backend for an order, so it sorts
// even where `songListSorting` is off.
export function downloadedSongSortFields(
  capabilities: Pick<BackendCapabilities, "songAlbumArtist">,
): SongSortField[] {
  return songSortFields({ ...capabilities, songListSorting: true }).filter(
    (field) => OFFLINE_SONG_SORT_FIELDS.includes(field),
  );
}

export const SONG_SORT_SPECS: SortFieldSpecs<Child, SongSortField> = {
  default: { value: () => undefined, order: true },
  addedAt: { value: () => undefined, order: true },
  alphabetical: TRACK_SORT_SPECS.alphabetical,
  artist: TRACK_SORT_SPECS.artist,
  albumArtist: TRACK_SORT_SPECS.albumArtist,
  album: TRACK_SORT_SPECS.album,
  year: TRACK_SORT_SPECS.year,
  duration: TRACK_SORT_SPECS.duration,
  playCount: TRACK_SORT_SPECS.playCount,
};
