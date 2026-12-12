import { isIndexBackedType } from "@/services/backend/serverTraits";
import { localArtistId, normalizeKey } from "@/services/local/keys";
import type { ServerType } from "@/stores/servers";
import { isLibraryTrack } from "@/utils/trackSource";

export type HiddenMatchable = {
  id: string;
  isRadio?: boolean;
  source?: unknown;
  artist?: string;
  artistId?: string;
  artists?: { id?: string; name?: string }[] | null;
  albumId?: string;
  genre?: string;
  genres?: { name?: string }[] | null;
};

export type HiddenIndex = {
  tracks: Record<string, unknown>;
  artists: Record<string, unknown>;
  allowed: Record<string, { artistKeys: readonly string[] }>;
};

export type HiddenReason = "track" | "artist" | null;

const hasOwn = Object.prototype.hasOwnProperty;

const has = (record: Record<string, unknown>, key: string | undefined) =>
  key != null && hasOwn.call(record, key);

export const isRecordEmpty = (record: Record<string, unknown>): boolean => {
  for (const _ in record) return false;
  return true;
};

export const isHiddenIndexEmpty = (index: HiddenIndex): boolean =>
  isRecordEmpty(index.tracks) && isRecordEmpty(index.artists);

// The ids an artist block can match a track by: every track artist plus
// `artistId`, which names the track artist on Subsonic, the album artist on
// Jellyfin (mapBaseItemToChild) and the album-artist group on the index-backed
// libraries. Jellyfin needs the album artist because it never splits
// "A feat. B" into separate artists, so a block of A would otherwise miss the
// tracks its own page lists. The index-backed libraries' `artists[]` all carry
// the group's id, so co-artists are matched by name: a local artist id is the
// hex of its normalized name.
export function artistMatchKeys(
  track: HiddenMatchable,
  serverType: ServerType | undefined,
): string[] {
  const artists = track.artists ?? [];
  if (serverType && isIndexBackedType(serverType)) {
    const keys = track.artistId ? [track.artistId] : [];
    const names =
      artists.length > 0
        ? artists.map((artist) => artist.name)
        : [track.artist];
    for (const name of names) {
      const key = normalizeKey(name);
      if (key) keys.push(localArtistId(key));
    }
    return keys;
  }
  const keys: string[] = [];
  for (const artist of artists) {
    if (artist.id) keys.push(artist.id);
  }
  if (track.artistId) keys.push(track.artistId);
  return keys;
}

// An exception only covers the blocks it was granted against, so a later block
// of a co-artist hides the track again.
export function blockedArtistKey(
  index: HiddenIndex,
  track: HiddenMatchable,
  serverType: ServerType | undefined,
): string | null {
  if (isRecordEmpty(index.artists)) return null;
  const excepted = has(index.allowed, track.id)
    ? index.allowed[track.id].artistKeys
    : null;
  for (const key of artistMatchKeys(track, serverType)) {
    if (has(index.artists, key) && !excepted?.includes(key)) return key;
  }
  return null;
}

export function hiddenReason(
  index: HiddenIndex,
  track: HiddenMatchable,
  serverType: ServerType | undefined,
): HiddenReason {
  if (!isLibraryTrack(track)) return null;
  if (has(index.tracks, track.id)) return "track";
  return blockedArtistKey(index, track, serverType) ? "artist" : null;
}

export function filterHidden<T extends HiddenMatchable>(
  tracks: T[],
  index: HiddenIndex,
  serverType: ServerType | undefined,
): T[] {
  if (isHiddenIndexEmpty(index)) return tracks;
  const visible = tracks.filter(
    (track) => hiddenReason(index, track, serverType) == null,
  );
  return visible.length === tracks.length ? tracks : visible;
}

// Filters a list about to be played and moves the requested start onto what
// survives: the same track when it is visible, otherwise the next visible one
// after it (the one that would have played next), else the last one before it.
export function filterHiddenFromStart<T extends HiddenMatchable>(
  tracks: T[],
  startIndex: number,
  index: HiddenIndex,
  serverType: ServerType | undefined,
): { tracks: T[]; startIndex: number } {
  if (isHiddenIndexEmpty(index)) return { tracks, startIndex };
  const visible: T[] = [];
  let start = -1;
  for (let i = 0; i < tracks.length; i += 1) {
    if (hiddenReason(index, tracks[i], serverType) != null) continue;
    if (start === -1 && i >= startIndex) start = visible.length;
    visible.push(tracks[i]);
  }
  if (visible.length === tracks.length) return { tracks, startIndex };
  return {
    tracks: visible,
    startIndex: start === -1 ? Math.max(0, visible.length - 1) : start,
  };
}

export type UnrecommendedIndex = {
  unrecommendedTracks: Record<string, unknown>;
  unrecommendedArtists: Record<string, unknown>;
  unrecommendedAlbums: Record<string, unknown>;
  unrecommendedGenres: Record<string, unknown>;
};

export type UnrecommendedReason = "track" | "artist" | "album" | "genre" | null;

// What a generated list was asked for: an artist's own mix keeps that artist,
// a genre's own mix keeps that genre.
export type UnrecommendedExceptions = {
  exceptArtistId?: string;
  exceptGenre?: string;
};

export const isUnrecommendedIndexEmpty = (index: UnrecommendedIndex): boolean =>
  isRecordEmpty(index.unrecommendedTracks) &&
  isRecordEmpty(index.unrecommendedArtists) &&
  isRecordEmpty(index.unrecommendedAlbums) &&
  isRecordEmpty(index.unrecommendedGenres);

// Genres are matched by name on every server: Subsonic has no genre ids, and a
// song's genre list is the only place every backend names them.
export const genreKey = (name: string | undefined): string | undefined => {
  const key = name?.trim().toLowerCase();
  return key || undefined;
};

export function trackGenreKeys(track: HiddenMatchable): string[] {
  const keys = new Set<string>();
  for (const genre of track.genres ?? []) {
    const key = genreKey(genre.name);
    if (key) keys.add(key);
  }
  const primary = genreKey(track.genre);
  if (primary) keys.add(primary);
  return [...keys];
}

export function unrecommendedArtistKey(
  index: UnrecommendedIndex,
  track: HiddenMatchable,
  serverType: ServerType | undefined,
  exceptArtistId?: string,
): string | null {
  if (isRecordEmpty(index.unrecommendedArtists)) return null;
  for (const key of artistMatchKeys(track, serverType)) {
    if (key !== exceptArtistId && has(index.unrecommendedArtists, key)) {
      return key;
    }
  }
  return null;
}

export function unrecommendedGenreKey(
  index: UnrecommendedIndex,
  track: HiddenMatchable,
  exceptGenre?: string,
): string | null {
  if (isRecordEmpty(index.unrecommendedGenres)) return null;
  const excepted = genreKey(exceptGenre);
  for (const key of trackGenreKeys(track)) {
    if (key !== excepted && has(index.unrecommendedGenres, key)) return key;
  }
  return null;
}

export function unrecommendedReason(
  index: UnrecommendedIndex,
  track: HiddenMatchable,
  serverType: ServerType | undefined,
  { exceptArtistId, exceptGenre }: UnrecommendedExceptions = {},
): UnrecommendedReason {
  if (!isLibraryTrack(track)) return null;
  if (has(index.unrecommendedTracks, track.id)) return "track";
  if (unrecommendedArtistKey(index, track, serverType, exceptArtistId)) {
    return "artist";
  }
  if (has(index.unrecommendedAlbums, track.albumId)) return "album";
  return unrecommendedGenreKey(index, track, exceptGenre) ? "genre" : null;
}

export type UnrecommendedCause = {
  kind: "artist" | "album" | "genre";
  key: string;
};

export function unrecommendedCause(
  index: UnrecommendedIndex,
  track: HiddenMatchable,
  serverType: ServerType | undefined,
): UnrecommendedCause | null {
  if (!isLibraryTrack(track) || has(index.unrecommendedTracks, track.id)) {
    return null;
  }
  const artist = unrecommendedArtistKey(index, track, serverType);
  if (artist) return { kind: "artist", key: artist };
  if (track.albumId && has(index.unrecommendedAlbums, track.albumId)) {
    return { kind: "album", key: track.albumId };
  }
  const genre = unrecommendedGenreKey(index, track);
  return genre ? { kind: "genre", key: genre } : null;
}

export function filterUnrecommended<T extends HiddenMatchable>(
  tracks: T[],
  index: UnrecommendedIndex,
  serverType: ServerType | undefined,
  exceptions: UnrecommendedExceptions = {},
): T[] {
  if (isUnrecommendedIndexEmpty(index)) return tracks;
  const kept = tracks.filter(
    (track) =>
      unrecommendedReason(index, track, serverType, exceptions) == null,
  );
  return kept.length === tracks.length ? tracks : kept;
}
