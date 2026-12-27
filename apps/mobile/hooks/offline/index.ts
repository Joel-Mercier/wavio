// Offline hooks, grouped by concern:
// - useDownloads        — download state (tracks/collections/progress/size) + actions
// - useDownloadsSearch  — sorted/searched list for the Offline downloads screen
// - useCollectionDownload — save/remove a playlist or album for offline
// - useOfflineAvailability — "can I open/play this offline?" (track/collection/detail)
// - useOfflineCollection  — reconstruct a saved collection for rendering/playback
// - useOfflineSearch3     — offline search over downloads + persisted cache
// - useOfflineTracks      — every downloaded track, for "Downloaded tracks" and offline "All tracks"

export {
  type CollectionDownloadStatus,
  type DownloadCollectionMeta,
  useCollectionDownload,
} from "./useCollectionDownload";
export {
  type PickDownloadLocationResult,
  useDownloadLocation,
} from "./useDownloadLocation";
export {
  useDownloadActions,
  useDownloadedCollections,
  useDownloadedTracksCount,
  useDownloadProgress,
  useDownloadQueueLength,
  useDownloadSizeByVolume,
  useHasDownloadedTracks,
  useOfflineDownloads,
  useOfflineModeEnabled,
  useSettledDownloadedTracks,
  useTotalDownloadSize,
} from "./useDownloads";
export { useDownloadsSearch } from "./useDownloadsSearch";
export {
  type LibrarySyncUiStatus,
  useLibrarySyncStatus,
} from "./useLibrarySyncStatus";
export { useOfflineAlbums } from "./useOfflineAlbums";
export { useOfflineArtist, useOfflineArtists } from "./useOfflineArtists";
export {
  isCollectionAvailableOffline,
  useHasOfflineAlbumCollections,
  useHasPlayableTracks,
  useIsArtistAvailableOffline,
  useIsCollectionAvailableOffline,
  useIsDetailCached,
  useIsTrackAvailableOffline,
} from "./useOfflineAvailability";
export { useOfflineAlbum, useOfflinePlaylist } from "./useOfflineCollection";
export { useOfflineSearch3 } from "./useOfflineSearch3";
export { useOfflineTracks } from "./useOfflineTracks";
