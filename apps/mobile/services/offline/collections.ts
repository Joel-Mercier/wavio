import { downloadedFileSuffix } from "@/services/offline/fileNaming";
import type {
  AlbumID3,
  AlbumWithSongsID3,
  Child,
  PlaylistWithSongs,
} from "@/services/openSubsonic/types";
import type { OfflineCollection, OfflineTrack } from "@/stores/offline";

// Reconstruct Subsonic-shaped data from the (per-server-scoped) offline store so
// downloaded playlist/album screens render and play with no server or React
// Query cache — e.g. after a logout that clears the persisted cache. Everything
// here reads only the data it's handed from the active scope's offline store, so
// it never bleeds content between servers.

// The single definition of "which tracks are protected by a collection" —
// used by removeCollection, removeAutoContent and planServerDeletions so
// deletion paths can't drift apart. Callers pass the collections that count as
// protective (e.g. all but the one being removed, or only user-saved ones).
export function trackIdsReferencedByCollections(
  collections: Iterable<OfflineCollection>,
): Set<string> {
  const referenced = new Set<string>();
  for (const collection of collections) {
    for (const trackId of collection.trackIds) {
      referenced.add(trackId);
    }
  }
  return referenced;
}

// Whether an album collection belongs to `artistId` — the single definition of
// artist credit used by every offline-artist derivation. A multi-artist album
// counts for its primary artistId AND every credited artist in `artists`.
export function collectionCreditsArtist(
  collection: OfflineCollection,
  artistId: string,
): boolean {
  if (collection.kind !== "album") return false;
  return (
    collection.artistId === artistId ||
    (collection.artists ?? []).some((artist) => artist.id === artistId)
  );
}

// The credited artists of an album collection as id/name pairs (primary first,
// deduped) for enumerating offline artists.
export function collectionArtistCredits(
  collection: OfflineCollection,
): { id: string; name: string }[] {
  if (collection.kind !== "album") return [];
  const credits: { id: string; name: string }[] = [];
  const seen = new Set<string>();
  if (collection.artistId) {
    credits.push({ id: collection.artistId, name: collection.artist ?? "" });
    seen.add(collection.artistId);
  }
  for (const artist of collection.artists ?? []) {
    if (seen.has(artist.id)) continue;
    seen.add(artist.id);
    credits.push(artist);
  }
  return credits;
}

export function offlineTrackToChild(track: OfflineTrack): Child {
  return {
    id: track.id,
    isDir: false,
    title: track.title,
    artist: track.artist,
    album: track.album,
    albumId: track.albumId,
    coverArt: track.coverArt,
    duration: track.duration,
    size: track.size,
    suffix: downloadedFileSuffix(track),
    track: track.track,
    discNumber: track.discNumber,
    displayAlbumArtist: track.albumArtist,
    year: track.year,
    genre: track.genre,
    sortName: track.sortName,
    artistId: track.artistId,
    artists: track.artists,
    replayGain: track.replayGain,
  };
}

// Completes a downloaded track with what its own record can't hold: `liked`, its
// entry in the live favorites (a favorite changes after the download), and
// `album`, whose credits name the artist of a download recorded without one.
export function withLibraryState(
  track: Child,
  liked: Child | undefined,
  album: OfflineCollection | undefined,
): Child {
  const credit =
    !track.artistId && !liked?.artistId && album
      ? collectionArtistCredits(album).find(({ name }) => name === track.artist)
      : undefined;
  if (!liked && !credit) return track;
  return {
    ...track,
    starred: liked?.starred,
    userRating: liked?.userRating,
    artistId: track.artistId ?? liked?.artistId ?? credit?.id,
    artists: track.artists ?? liked?.artists,
    replayGain: track.replayGain ?? liked?.replayGain,
  };
}

// An artist's downloaded tracks, in the order of its discography (`albums`, as
// getArtist lists them) and by disc/track within an album. Downloads recorded
// before albumId was kept only carry the album name, so those match by name.
export function artistTracksFromDownloads(
  tracks: Child[],
  albums: Pick<AlbumID3, "id" | "name">[],
): Child[] {
  const orderById = new Map(albums.map((album, index) => [album.id, index]));
  const orderByName = new Map(
    albums.map((album, index) => [album.name, index]),
  );
  const albumIndex = (track: Child) =>
    track.albumId
      ? orderById.get(track.albumId)
      : orderByName.get(track.album ?? "");
  return tracks
    .filter((track) => albumIndex(track) !== undefined)
    .sort(
      (a, b) =>
        (albumIndex(a) ?? 0) - (albumIndex(b) ?? 0) ||
        (a.discNumber ?? 0) - (b.discNumber ?? 0) ||
        (a.track ?? 0) - (b.track ?? 0),
    );
}

function collectionTracks(
  collection: OfflineCollection,
  downloadedTracks: Record<string, OfflineTrack>,
): Child[] {
  return collection.trackIds
    .map((trackId) => downloadedTracks[trackId])
    .filter((track): track is OfflineTrack => Boolean(track))
    .map(offlineTrackToChild);
}

export function offlineCollectionToPlaylist(
  collection: OfflineCollection,
  downloadedTracks: Record<string, OfflineTrack>,
): PlaylistWithSongs {
  const entry = collectionTracks(collection, downloadedTracks);
  const savedAt = new Date(collection.savedAt);
  return {
    id: collection.id,
    name: collection.name,
    coverArt: collection.coverArt,
    owner: collection.owner,
    songCount: collection.songCount,
    duration: entry.reduce((total, track) => total + (track.duration ?? 0), 0),
    changed: savedAt,
    created: savedAt,
    entry,
  };
}

export function offlineCollectionToAlbum(
  collection: OfflineCollection,
  downloadedTracks: Record<string, OfflineTrack>,
): AlbumWithSongsID3 {
  // The library sync appends trackIds in crawl order, not album order. Sorting
  // by disc/track restores it; tracks downloaded before those fields existed
  // all compare equal, so their saved order is kept (stable sort).
  const song = collectionTracks(collection, downloadedTracks).sort(
    (a, b) =>
      (a.discNumber ?? 0) - (b.discNumber ?? 0) ||
      (a.track ?? 0) - (b.track ?? 0),
  );
  return {
    id: collection.id,
    name: collection.name,
    coverArt: collection.coverArt,
    artist: collection.artist,
    artistId: collection.artistId,
    artists: collection.artists,
    year: collection.year,
    songCount: collection.songCount,
    duration: song.reduce((total, track) => total + (track.duration ?? 0), 0),
    created: new Date(collection.savedAt),
    song,
  };
}
