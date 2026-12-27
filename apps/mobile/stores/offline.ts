import { create } from "zustand";
import { persist } from "zustand/middleware";
import { createThrottledScopedJSONStorage } from "@/config/storage";
import type { Child } from "@/services/openSubsonic/types";
import { currentAuthScope } from "@/stores/auth";
import createSelectors from "@/utils/createSelectors";

// Who caused a track/collection to be downloaded, highest rank first. "user" =
// an explicit save (single-track download, "Save for offline" on a collection,
// and liked songs downloaded before the automatic downloads existed); "rule" =
// an automatic download (liked songs, liked albums, playlists — see
// services/offline/autoDownloadService.ts); "auto" = the extended-offline
// library sync. Absent means "user" so data persisted before the flag existed
// keeps its explicit-save semantics. Each owner only ever removes its own
// content, and a higher rank takes over content a lower one fetched.
export type OfflineSource = "user" | "rule" | "auto";

export type AutoDownloadKind = "song" | "album" | "playlist";

// A per-item exception to the automatic downloads, keyed by
// `${kind}:${id}` (autoDownloadKey). "exclude" is written when the user removes
// an automatic download, so the next sync doesn't fetch it again; "include"
// opts a playlist the rule skips by default (a smart playlist) back in. The
// name is kept so the exclusions can be listed with no server.
export type AutoDownloadOverride = {
  mode: "include" | "exclude";
  kind: AutoDownloadKind;
  name: string;
};

export type OfflineTrack = {
  id: string;
  title: string;
  artist?: string;
  album?: string;
  // Absent on downloads made before it was recorded; match those by `album`.
  albumId?: string;
  duration: number;
  coverArt?: string;
  path: string;
  size: number;
  downloadedAt: string;
  source?: OfflineSource;
  track?: number;
  discNumber?: number;
  // Kept so a downloaded list stays sortable by these fields with no server and
  // no React Query cache (see utils/trackSort). Tracks downloaded before this
  // existed simply have none, and the sort sheet hides the options they'd need.
  albumArtist?: string;
  year?: number;
  genre?: string;
  sortName?: string;
  // What blocked artists, "Go to artist" and ReplayGain read. Absent on
  // downloads made before they were recorded, until a sync or a save lists the
  // track again (services/offline/serverTags.ts).
  artistId?: string;
  artists?: { id: string; name: string }[];
  replayGain?: Child["replayGain"];
  // What the server said the source file was, captured when the download ran.
  // The saved file's own format and size live in `path`/`size`; these are the
  // only record of what it was made *from*, so a 320 kbps download of a FLAC
  // stays tellable from a genuine mp3 source even when the queue entry came from
  // the offline library (offlineTrackToChild describes the file, not the
  // source). Absent on downloads made before this existed.
  sourceSuffix?: string;
  sourceBitRate?: number;
  sourceSamplingRate?: number;
  // The container the saved file actually is, recorded at download time. Used to
  // be derived by taking the extension off `path`, which stops being reliable
  // once a download can live in a user-picked folder: a SAF `content://` URI is
  // a provider document id, not a file path. Absent on downloads made before
  // this existed, which fall back to the old parse (see downloadedFileSuffix).
  fileSuffix?: string;
  metadata?: Record<string, unknown>;
};

export type OfflineCollection = {
  id: string;
  kind: "playlist" | "album";
  name: string;
  songCount: number;
  trackIds: string[];
  coverArt?: string;
  owner?: string;
  artist?: string;
  artistId?: string;
  // Every credited artist (AlbumID3.artists) — a multi-artist album belongs to
  // all of them, not just the primary artistId, so each stays browsable
  // offline.
  artists?: { id: string; name: string }[];
  year?: number;
  savedAt: string;
  source?: OfflineSource;
  // The server-side version an automatic download was last fetched at, so an
  // unchanged album or playlist isn't fetched again on every sync.
  ruleVersion?: string;
};

// Why services/offline/collectionAdoption.ts left a collection unregistered:
// one of its tracks wasn't downloaded. It is not fetched again until that track
// lands or `version` changes.
export type IncompleteCollection = { version: string; missingTrackId: string };

// Queue entries carry the source through app restarts (the queue is persisted),
// so a resumed auto download is still removable by disabling extended offline.
export type QueuedTrack = Child & { offlineSource?: OfflineSource };

// No "completed": a finished download drops its progress entry, since
// downloadedTracks already records it and every entry kept here is re-spread and
// re-persisted on each write.
export type DownloadStatus = "pending" | "downloading" | "failed" | "paused";

export type DownloadProgress = {
  trackId: string;
  status: DownloadStatus;
  progress: number; // 0-100
  error?: string;
};

export interface OfflineStore {
  // The liked-songs automatic download (named before the other rules existed).
  offlineModeEnabled: boolean;
  setOfflineModeEnabled: (enabled: boolean) => void;
  autoDownloadLikedAlbums: boolean;
  setAutoDownloadLikedAlbums: (enabled: boolean) => void;
  autoDownloadPlaylists: boolean;
  setAutoDownloadPlaylists: (enabled: boolean) => void;
  autoDownloadOverrides: Record<string, AutoDownloadOverride>;
  // A null update drops the entry.
  updateAutoDownloadOverrides: (
    updates: Record<string, AutoDownloadOverride | null>,
  ) => void;
  // The liked songs as of the last successful listing, null before the first.
  // Lets a rule be switched off (or an album unliked) while offline without
  // deleting a song that is still liked.
  likedSongIds: string[] | null;
  setLikedSongIds: (ids: string[] | null) => void;

  downloadedTracks: Record<string, OfflineTrack>;
  addDownloadedTrack: (track: OfflineTrack) => void;
  addDownloadedTracks: (tracks: OfflineTrack[]) => void;
  removeDownloadedTrack: (trackId: string) => void;
  // Drops the tracks and their progress entries in one write.
  removeManyDownloadedTracks: (trackIds: string[]) => void;
  clearAllDownloads: () => void;

  downloadedCollections: Record<string, OfflineCollection>;
  addDownloadedCollection: (collection: OfflineCollection) => void;
  addDownloadedCollections: (collections: OfflineCollection[]) => void;
  appendCollectionTrackIds: (updates: Record<string, string[]>) => void;
  replaceCollectionTrackIds: (updates: Record<string, string[]>) => void;
  removeDownloadedCollection: (collectionId: string) => void;
  removeDownloadedCollections: (collectionIds: string[]) => void;
  getDownloadedCollections: () => OfflineCollection[];

  // Keyed by `${kind}|${id}`; a null update drops the entry.
  incompleteCollections: Record<string, IncompleteCollection>;
  updateIncompleteCollections: (
    updates: Record<string, IncompleteCollection | null>,
  ) => void;

  downloadProgress: Record<string, DownloadProgress>;
  setDownloadProgress: (trackId: string, progress: DownloadProgress) => void;
  setManyDownloadProgress: (entries: DownloadProgress[]) => void;
  removeDownloadProgress: (trackId: string) => void;
  removeManyDownloadProgress: (trackIds: string[]) => void;
  clearFailedDownloads: () => void;

  downloadQueue: QueuedTrack[];
  addToDownloadQueue: (track: QueuedTrack) => void;
  addManyToDownloadQueue: (tracks: QueuedTrack[]) => void;
  setQueuedTrackSource: (trackId: string, source: OfflineSource) => void;
  setQueuedTracksSource: (trackIds: string[], source: OfflineSource) => void;
  removeFromDownloadQueue: (trackId: string) => void;
  removeManyFromDownloadQueue: (trackIds: string[]) => void;
  clearDownloadQueue: () => void;
  // One write per download outcome instead of three or four: every write
  // re-serializes the persisted store, queue included.
  completeDownloads: (tracks: OfflineTrack[]) => void;
  failDownload: (progress: DownloadProgress, dequeue: boolean) => void;

  // Offline album/playlist/artist covers downloaded by the extended-offline
  // sync, keyed by coverArt id → file:// URI (see utils/artwork.ts fallback).
  // artworkCachedAt records when each cover was fetched so stale covers get
  // re-fetched (Jellyfin coverArt ids are stable across image changes).
  artworkCache: Record<string, string>;
  artworkCachedAt: Record<string, string>;
  // Cover ids that have no file of their own but resolve to one that does: a
  // track's per-file cover id → its album's, an artist id → the artist's cover
  // id. Covers are cached once per album/playlist/artist (a library's worth of
  // per-track covers would be thousands of downloads of the same images), so
  // without this every track row and artist avatar dead-ends on the server
  // while offline.
  artworkAliases: Record<string, string>;
  // Covers land a few at a time, so they are committed in batches: every write
  // copies both maps whole.
  addCachedArtworks: (entries: Record<string, string>) => void;
  removeCachedArtwork: (coverArtIds: string[]) => void;
  addArtworkAliases: (aliases: Record<string, string>) => void;
  pruneArtworkAliases: (pendingTargets?: ReadonlySet<string>) => void;
  clearArtworkCache: () => void;

  isTrackDownloaded: (trackId: string) => boolean;
  getDownloadedTrack: (trackId: string) => OfflineTrack | null;
  getDownloadedTracksList: () => OfflineTrack[];
  getTotalDownloadSize: () => number;
  getDownloadedTracksCount: () => number;
  __reset: () => void;
}

const initialOfflineState = {
  offlineModeEnabled: false,
  autoDownloadLikedAlbums: false,
  autoDownloadPlaylists: false,
  autoDownloadOverrides: {} as Record<string, AutoDownloadOverride>,
  likedSongIds: null as string[] | null,
  downloadedTracks: {} as Record<string, OfflineTrack>,
  downloadedCollections: {} as Record<string, OfflineCollection>,
  incompleteCollections: {} as Record<string, IncompleteCollection>,
  downloadProgress: {} as Record<string, DownloadProgress>,
  downloadQueue: [] as QueuedTrack[],
  artworkCache: {} as Record<string, string>,
  artworkCachedAt: {} as Record<string, string>,
  artworkAliases: {} as Record<string, string>,
};

const useOfflineBase = create<OfflineStore>()(
  persist(
    (set, get) => ({
      ...initialOfflineState,

      __reset: () => {
        set(() => ({ ...initialOfflineState }));
      },

      setOfflineModeEnabled: (enabled) => {
        set({ offlineModeEnabled: enabled });
      },

      setAutoDownloadLikedAlbums: (enabled) => {
        set({ autoDownloadLikedAlbums: enabled });
      },

      setAutoDownloadPlaylists: (enabled) => {
        set({ autoDownloadPlaylists: enabled });
      },

      updateAutoDownloadOverrides: (updates) => {
        set((state) => {
          const autoDownloadOverrides = { ...state.autoDownloadOverrides };
          let changed = false;
          for (const [key, override] of Object.entries(updates)) {
            if (override) {
              const current = autoDownloadOverrides[key];
              if (
                current?.mode === override.mode &&
                current.name === override.name
              ) {
                continue;
              }
              autoDownloadOverrides[key] = override;
              changed = true;
            } else if (key in autoDownloadOverrides) {
              delete autoDownloadOverrides[key];
              changed = true;
            }
          }
          return changed ? { autoDownloadOverrides } : state;
        });
      },

      setLikedSongIds: (ids) => {
        set({ likedSongIds: ids });
      },

      addDownloadedTrack: (track) => {
        set((state) => ({
          downloadedTracks: {
            ...state.downloadedTracks,
            [track.id]: track,
          },
        }));
      },

      addDownloadedTracks: (tracks) => {
        if (tracks.length === 0) return;
        set((state) => {
          const downloadedTracks = { ...state.downloadedTracks };
          for (const track of tracks) {
            downloadedTracks[track.id] = track;
          }
          return { downloadedTracks };
        });
      },

      removeDownloadedTrack: (trackId) => {
        set((state) => {
          const { [trackId]: _removed, ...remainingTracks } =
            state.downloadedTracks;
          return {
            downloadedTracks: remainingTracks,
          };
        });
      },

      removeManyDownloadedTracks: (trackIds) => {
        if (trackIds.length === 0) return;
        set((state) => {
          const downloadedTracks = { ...state.downloadedTracks };
          const downloadProgress = { ...state.downloadProgress };
          for (const trackId of trackIds) {
            delete downloadedTracks[trackId];
            delete downloadProgress[trackId];
          }
          return { downloadedTracks, downloadProgress };
        });
      },

      clearAllDownloads: () => {
        set({
          downloadedTracks: {},
          downloadedCollections: {},
          downloadProgress: {},
          downloadQueue: [],
          artworkCache: {},
          artworkCachedAt: {},
          artworkAliases: {},
        });
      },

      addCachedArtworks: (entries) => {
        const coverArtIds = Object.keys(entries);
        if (coverArtIds.length === 0) return;
        const cachedAt = new Date().toISOString();
        set((state) => {
          const artworkCache = { ...state.artworkCache, ...entries };
          const artworkCachedAt = { ...state.artworkCachedAt };
          for (const coverArtId of coverArtIds) {
            artworkCachedAt[coverArtId] = cachedAt;
          }
          return { artworkCache, artworkCachedAt };
        });
      },

      removeCachedArtwork: (coverArtIds) => {
        if (coverArtIds.length === 0) return;
        set((state) => {
          const artworkCache = { ...state.artworkCache };
          const artworkCachedAt = { ...state.artworkCachedAt };
          for (const coverArtId of coverArtIds) {
            delete artworkCache[coverArtId];
            delete artworkCachedAt[coverArtId];
          }
          return { artworkCache, artworkCachedAt };
        });
      },

      addArtworkAliases: (aliases) => {
        set((state) => {
          const artworkAliases = { ...state.artworkAliases };
          let changed = false;
          for (const [coverArtId, target] of Object.entries(aliases)) {
            if (artworkAliases[coverArtId] === target) continue;
            artworkAliases[coverArtId] = target;
            changed = true;
          }
          return changed ? { artworkAliases } : state;
        });
      },

      // An alias is only ever a pointer at a cached cover, so one whose target
      // is gone (its album was deleted server-side) goes with it.
      //
      // `pendingTargets` is the artwork queue's in-flight set: aliases are
      // written the instant a save starts, while the cover they point at is
      // still queued, so a prune firing in that window would drop every alias of
      // the save in progress — leaving those tracks on the fallback icon and
      // making the next backfill fetch one cover per *track* instead of one per
      // album. Same window `pruneOrphaned` protects the cover file itself in.
      pruneArtworkAliases: (pendingTargets) => {
        set((state) => {
          const artworkAliases: Record<string, string> = {};
          let removed = 0;
          for (const [coverArtId, target] of Object.entries(
            state.artworkAliases,
          )) {
            if (state.artworkCache[target] || pendingTargets?.has(target)) {
              artworkAliases[coverArtId] = target;
            } else removed++;
          }
          return removed > 0 ? { artworkAliases } : state;
        });
      },

      clearArtworkCache: () => {
        set({ artworkCache: {}, artworkCachedAt: {}, artworkAliases: {} });
      },

      addDownloadedCollection: (collection) => {
        set((state) => ({
          downloadedCollections: {
            ...state.downloadedCollections,
            [collection.id]: collection,
          },
        }));
      },

      // Bulk writes for the library sync: one store write (and one persist
      // serialization) per page instead of one per collection/track.
      addDownloadedCollections: (collections) => {
        if (collections.length === 0) return;
        set((state) => {
          const downloadedCollections = { ...state.downloadedCollections };
          for (const collection of collections) {
            downloadedCollections[collection.id] = collection;
          }
          return { downloadedCollections };
        });
      },

      appendCollectionTrackIds: (updates) => {
        set((state) => {
          const downloadedCollections = { ...state.downloadedCollections };
          let changed = false;
          for (const [collectionId, trackIds] of Object.entries(updates)) {
            const collection = downloadedCollections[collectionId];
            if (!collection) continue;
            const seen = new Set(collection.trackIds);
            const additions = trackIds.filter((id) => !seen.has(id));
            if (additions.length === 0) continue;
            downloadedCollections[collectionId] = {
              ...collection,
              trackIds: [...collection.trackIds, ...additions],
            };
            changed = true;
          }
          return changed ? { downloadedCollections } : state;
        });
      },

      replaceCollectionTrackIds: (updates) => {
        set((state) => {
          const downloadedCollections = { ...state.downloadedCollections };
          let changed = false;
          for (const [collectionId, trackIds] of Object.entries(updates)) {
            const collection = downloadedCollections[collectionId];
            if (!collection) continue;
            downloadedCollections[collectionId] = { ...collection, trackIds };
            changed = true;
          }
          return changed ? { downloadedCollections } : state;
        });
      },

      removeDownloadedCollection: (collectionId) => {
        set((state) => {
          const { [collectionId]: _removed, ...remaining } =
            state.downloadedCollections;
          return { downloadedCollections: remaining };
        });
      },

      removeDownloadedCollections: (collectionIds) => {
        if (collectionIds.length === 0) return;
        set((state) => {
          const removed = new Set(collectionIds);
          const downloadedCollections: Record<string, OfflineCollection> = {};
          for (const [id, collection] of Object.entries(
            state.downloadedCollections,
          )) {
            if (!removed.has(id)) downloadedCollections[id] = collection;
          }
          return { downloadedCollections };
        });
      },

      getDownloadedCollections: () => {
        const { downloadedCollections } = get();
        return Object.values(downloadedCollections);
      },

      updateIncompleteCollections: (updates) => {
        set((state) => {
          const incompleteCollections = { ...state.incompleteCollections };
          for (const [key, entry] of Object.entries(updates)) {
            if (entry) incompleteCollections[key] = entry;
            else delete incompleteCollections[key];
          }
          return { incompleteCollections };
        });
      },

      setDownloadProgress: (trackId, progress) => {
        set((state) => ({
          downloadProgress: {
            ...state.downloadProgress,
            [trackId]: progress,
          },
        }));
      },

      setManyDownloadProgress: (entries) => {
        if (entries.length === 0) return;
        set((state) => {
          const downloadProgress = { ...state.downloadProgress };
          for (const entry of entries) {
            downloadProgress[entry.trackId] = entry;
          }
          return { downloadProgress };
        });
      },

      removeDownloadProgress: (trackId) => {
        set((state) => {
          const { [trackId]: _removed, ...remainingProgress } =
            state.downloadProgress;
          return {
            downloadProgress: remainingProgress,
          };
        });
      },

      removeManyDownloadProgress: (trackIds) => {
        if (trackIds.length === 0) return;
        set((state) => {
          const downloadProgress = { ...state.downloadProgress };
          for (const trackId of trackIds) {
            delete downloadProgress[trackId];
          }
          return { downloadProgress };
        });
      },

      clearFailedDownloads: () => {
        set((state) => {
          const remaining: Record<string, DownloadProgress> = {};
          for (const [id, progress] of Object.entries(state.downloadProgress)) {
            if (progress.status !== "failed") {
              remaining[id] = progress;
            }
          }
          return { downloadProgress: remaining };
        });
      },

      addToDownloadQueue: (track) => {
        set((state) => {
          if (state.downloadQueue.some((t) => t.id === track.id)) {
            return state;
          }
          return {
            downloadQueue: [...state.downloadQueue, track],
          };
        });
      },

      addManyToDownloadQueue: (tracks) => {
        if (tracks.length === 0) return;
        set((state) => {
          const seen = new Set(state.downloadQueue.map((t) => t.id));
          const additions = tracks.filter((t) => !seen.has(t.id));
          if (additions.length === 0) return state;
          return {
            downloadQueue: [...state.downloadQueue, ...additions],
          };
        });
      },

      setQueuedTrackSource: (trackId, source) => {
        set((state) => ({
          downloadQueue: state.downloadQueue.map((t) =>
            t.id === trackId ? { ...t, offlineSource: source } : t,
          ),
        }));
      },

      setQueuedTracksSource: (trackIds, source) => {
        if (trackIds.length === 0) return;
        const ids = new Set(trackIds);
        set((state) => ({
          downloadQueue: state.downloadQueue.map((t) =>
            ids.has(t.id) ? { ...t, offlineSource: source } : t,
          ),
        }));
      },

      removeFromDownloadQueue: (trackId) => {
        set((state) => ({
          downloadQueue: state.downloadQueue.filter((t) => t.id !== trackId),
        }));
      },

      removeManyFromDownloadQueue: (trackIds) => {
        if (trackIds.length === 0) return;
        set((state) => {
          const removed = new Set(trackIds);
          const downloadProgress = { ...state.downloadProgress };
          for (const trackId of trackIds) {
            delete downloadProgress[trackId];
          }
          return {
            downloadQueue: state.downloadQueue.filter(
              (t) => !removed.has(t.id),
            ),
            downloadProgress,
          };
        });
      },

      clearDownloadQueue: () => {
        set({ downloadQueue: [] });
      },

      completeDownloads: (tracks) => {
        if (tracks.length === 0) return;
        set((state) => {
          const done = new Set(tracks.map((track) => track.id));
          const downloadedTracks = { ...state.downloadedTracks };
          const downloadProgress = { ...state.downloadProgress };
          for (const track of tracks) {
            downloadedTracks[track.id] = track;
            delete downloadProgress[track.id];
          }
          return {
            downloadedTracks,
            downloadQueue: state.downloadQueue.filter((t) => !done.has(t.id)),
            downloadProgress,
          };
        });
      },

      failDownload: (progress, dequeue) => {
        set((state) => ({
          downloadProgress: {
            ...state.downloadProgress,
            [progress.trackId]: progress,
          },
          ...(dequeue && {
            downloadQueue: state.downloadQueue.filter(
              (t) => t.id !== progress.trackId,
            ),
          }),
        }));
      },

      isTrackDownloaded: (trackId) => {
        const { downloadedTracks } = get();
        return trackId in downloadedTracks;
      },

      getDownloadedTrack: (trackId) => {
        const { downloadedTracks } = get();
        return downloadedTracks[trackId] || null;
      },

      getDownloadedTracksList: () => {
        const { downloadedTracks } = get();
        return Object.values(downloadedTracks);
      },

      getTotalDownloadSize: () => {
        const { downloadedTracks } = get();
        return Object.values(downloadedTracks).reduce(
          (total, track) => total + track.size,
          0,
        );
      },

      getDownloadedTracksCount: () => {
        const { downloadedTracks } = get();
        return Object.keys(downloadedTracks).length;
      },
    }),
    {
      name: "offlineStore",
      storage: createThrottledScopedJSONStorage(currentAuthScope, 2000),
      skipHydration: true,
      partialize: (state) => ({
        offlineModeEnabled: state.offlineModeEnabled,
        autoDownloadLikedAlbums: state.autoDownloadLikedAlbums,
        autoDownloadPlaylists: state.autoDownloadPlaylists,
        autoDownloadOverrides: state.autoDownloadOverrides,
        likedSongIds: state.likedSongIds,
        downloadedTracks: state.downloadedTracks,
        downloadedCollections: state.downloadedCollections,
        incompleteCollections: state.incompleteCollections,
        downloadQueue: state.downloadQueue,
        downloadProgress: state.downloadProgress,
        artworkCache: state.artworkCache,
        artworkCachedAt: state.artworkCachedAt,
        artworkAliases: state.artworkAliases,
      }),
    },
  ),
);

const useOffline = createSelectors(useOfflineBase);

export default useOffline;
