import { Orientation } from "expo-screen-orientation";
import { Dimensions } from "react-native";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import {
  clampHomeShortcutsCount,
  DEFAULT_HOME_SHORTCUTS,
} from "@/config/homeShortcuts";
import i18n, { applyZodLocale, type TSupportedLanguages } from "@/config/i18n";
import { zustandStorage } from "@/config/storage";
import type { QueueStyle, SongsBetween } from "@/services/queueStyle/styles";
import { type AlbumSortType, DEFAULT_ALBUM_SORT } from "@/utils/albumSort";
import { type ArtistSortType, DEFAULT_ARTIST_SORT } from "@/utils/artistSort";
import createSelectors from "@/utils/createSelectors";
import { DEFAULT_LIBRARY_SORT, type LibrarySort } from "@/utils/librarySort";
import {
  DEFAULT_LYRIC_LAYER_SIZES,
  LYRIC_LAYER_KINDS,
  type LyricLayerKind,
  type LyricLeadLayer,
  type LyricsTextSize,
  normalizeLayerOrder,
} from "@/utils/lyrics";
import { DEFAULT_PLAYLIST_FOLDER_SEPARATOR } from "@/utils/playlistFolders";
import { DEFAULT_SONG_SORT, type SongSortType } from "@/utils/songSort";
import type { SortType } from "@/utils/sort";
import type { OfflineTrackSortType, TrackSortType } from "@/utils/trackSort";
import {
  DEFAULT_YOUR_PLAYLISTS_SORT,
  type YourPlaylistsSort,
} from "@/utils/yourPlaylistsSort";

// Width (dp) at or above which the app switches to its "wide" layout: left
// sidebar nav, docked player, two-column player, larger grids.
export const WIDE_LAYOUT_BREAKPOINT = 600;
// Width of the wide layout's left tab bar column; the player docks to its bottom.
export const SIDEBAR_WIDTH = 240;

const isWideLayout = (windowWidth: number) =>
  windowWidth >= WIDE_LAYOUT_BREAKPOINT;

// "raw" streams the source file untouched (bit-perfect); the others ask the
// server to transcode to that codec via the Subsonic `format=` param.
export type StreamFormat = "raw" | "flac" | "opus" | "mp3" | "aac";

// Streaming format used on cellular. "same" defers to the Wi-Fi setting, which
// is what makes a per-network codec opt-in: the default keeps one format
// everywhere, and only a deliberate pick differs on cellular.
export type CellularStreamFormat = StreamFormat | "same";

// How many upcoming queue tracks the prefetch cache pins (issue #163), and the
// disk ceiling it may never exceed. The budget is the harder rule of the two: if
// the pinned window doesn't fit, the window truncates rather than the cap
// stretching, so the number of tracks a user picks is a ceiling and not a
// promise (a lossless library reaches the cap far sooner than a lossy one).
export const TRACK_CACHE_COUNTS = [3, 5, 10, 20] as const;
export const AUTO_BACKUP_KEEP_MIN = 1;
export const AUTO_BACKUP_KEEP_MAX = 30;
export const AUTO_BACKUP_KEEP_DEFAULT = 7;

export type TrackCacheCount = (typeof TRACK_CACHE_COUNTS)[number];

export const APP_FEATURES = [
  "podcasts",
  "internetRadio",
  "audiobooks",
] as const;
export type AppFeature = (typeof APP_FEATURES)[number];

export const TRACK_CACHE_BUDGETS_MB = [250, 500, 1000, 2000] as const;
export type TrackCacheBudgetMb = (typeof TRACK_CACHE_BUDGETS_MB)[number];

// The optional buttons of the Android media notification. The system has room
// for one on each side of previous / play / next.
export const MEDIA_CONTROL_BUTTONS = [
  "seekBackward",
  "seekForward",
  "favorite",
  "shuffle",
  "repeat",
] as const;
export type MediaControlButton = (typeof MEDIA_CONTROL_BUTTONS)[number];
export type MediaControlSide = "left" | "right";

export const FLOATING_PLAYER_ACTIONS = [
  "cast",
  "favorite",
  "shuffle",
  "repeat",
  "skipPrevious",
  "skipNext",
  "seekBackward",
  "seekForward",
] as const;
export type FloatingPlayerAction = (typeof FLOATING_PLAYER_ACTIONS)[number];
export type FloatingPlayerSlot = 1 | 2;

// A button can't fill both slots: picking the other slot's swaps them.
function pickSlot<T>(
  [first, second]: [T | null, T | null],
  slot: "first" | "second",
  value: T | null,
): [T | null, T | null] {
  const next: [T | null, T | null] =
    slot === "first" ? [value, second] : [first, value];
  if (value === null || next[0] !== next[1]) return next;
  return [second, first];
}

// The single-setting layouts persisted before v3.
const LEGACY_MEDIA_CONTROLS_LAYOUTS: Record<
  string,
  [MediaControlButton | null, MediaControlButton | null]
> = {
  seek: ["seekBackward", "seekForward"],
  favoriteAndSeekForward: ["favorite", "seekForward"],
  seekBackwardAndFavorite: ["seekBackward", "favorite"],
  favorite: ["favorite", null],
  none: [null, null],
};

// Genre tag rows shown on the internet radio stations home screen, used when
// the user hasn't customized them.
export const DEFAULT_INTERNET_RADIO_FEED_TAGS = ["jazz", "rock", "news"];

// Sort values are `<field>Asc` / `<field>Desc` everywhere; the field specs that
// give them meaning live next to the list they sort (utils/trackSort.ts for
// tracks, utils/librarySort.ts for the library index, the screen itself for
// genres). See utils/sort.ts.
export type GenreSortField = "alphabetical" | "songCount" | "albumCount";
export type GenresSort = SortType<GenreSortField>;

export type DownloadsSort = OfflineTrackSortType;

// Buckets select which kinds of rows the library lists; "downloaded" is not one
// of them — it narrows the selected buckets to offline content.
export type LibraryBucketFilter =
  | "artists"
  | "albums"
  | "playlists"
  | "podcasts"
  | "radioStations"
  | "folders";

export type LibraryFilter = LibraryBucketFilter | "downloaded";

// list = single-column rows, grid = responsive multi-column cards. Persisted
// per album-list screen (keyed in `albumScreenLayouts`) via
// `useAlbumScreenLayout`.
export type AlbumScreenLayout = "list" | "grid";

// Speed presets offered for podcast episodes; music always plays at 1×, so this
// only ever applies to spoken word. The ceiling is 2 because Android's ExoPlayer
// coerces the rate into 0.1–2.0 — a higher preset would silently do nothing.
export const PODCAST_PLAYBACK_RATES = [0.5, 0.8, 1, 1.2, 1.5, 1.8, 2] as const;

const MIN_PODCAST_PLAYBACK_RATE = 0.5;
const MAX_PODCAST_PLAYBACK_RATE = 2;

// Guards both the setter and the persisted value: a rate outside the engine's
// range is coerced natively, leaving the UI showing a speed that isn't playing.
export const clampPodcastPlaybackRate = (rate: number) =>
  Number.isFinite(rate)
    ? Math.min(
        MAX_PODCAST_PLAYBACK_RATE,
        Math.max(MIN_PODCAST_PLAYBACK_RATE, rate),
      )
    : 1;

// Action fired when a track row is swiped. "off" disables the gesture. Named
// per side (swipeLeftAction = the left-anchored, right-drag action) to leave
// room for a future right-side swipe.
export type SwipeAction =
  | "off"
  | "addToQueue"
  | "playNext"
  | "favorite"
  | "rate"
  | "showInfo"
  | "addToPlaylist";

interface AppStore {
  locale: TSupportedLanguages | null;
  setLocale: (locale: TSupportedLanguages) => void;
  showDrawer: boolean;
  setShowDrawer: (showDrawer: boolean) => void;
  showAddTab: boolean;
  setShowAddTab: (showAddTab: boolean) => void;
  showEmptyHomeSections: boolean;
  setShowEmptyHomeSections: (showEmptyHomeSections: boolean) => void;
  // Home feed sections hidden via Settings > Display settings. Values are
  // HOME_SECTION_CATALOG keys (utils/homeFeed.ts); stored as the hidden list
  // so sections added in future releases default to visible.
  hiddenHomeSections: string[];
  setHiddenHomeSections: (hiddenHomeSections: string[]) => void;
  // Home feed section order, as HOME_SECTION_CATALOG keys (utils/homeFeed.ts).
  // Empty means the order buildHomeFeed produces; keys missing from a saved
  // order (sections shipped after it was saved) keep their built position.
  homeSectionOrder: string[];
  setHomeSectionOrder: (homeSectionOrder: string[]) => void;
  // Hiding never touches the feature's own stores, so turning it back on
  // restores it as it was.
  hiddenFeatures: AppFeature[];
  setFeatureEnabled: (feature: AppFeature, enabled: boolean) => void;
  pinFavoritesShortcut: boolean;
  setPinFavoritesShortcut: (pinFavoritesShortcut: boolean) => void;
  showShuffleLibraryShortcut: boolean;
  setShowShuffleLibraryShortcut: (showShuffleLibraryShortcut: boolean) => void;
  homeShortcutsCount: number;
  setHomeShortcutsCount: (homeShortcutsCount: number) => void;
  // "off" hides lyrics entirely; "server" uses only server-embedded lyrics;
  // "all" also falls back to lrclib.net when the server has none.
  lyricsSource: "off" | "server" | "all";
  setLyricsSource: (lyricsSource: "off" | "server" | "all") => void;
  karaokeEnabled: boolean;
  setKaraokeEnabled: (karaokeEnabled: boolean) => void;
  karaokeWordFill: boolean;
  setKaraokeWordFill: (karaokeWordFill: boolean) => void;
  lyricsTranslationLang: string | null;
  setLyricsTranslationLang: (lyricsTranslationLang: string | null) => void;
  lyricsShowTranslation: boolean;
  setLyricsShowTranslation: (lyricsShowTranslation: boolean) => void;
  lyricsShowPronunciation: boolean;
  setLyricsShowPronunciation: (lyricsShowPronunciation: boolean) => void;
  lyricsShowOriginal: boolean;
  setLyricsShowOriginal: (lyricsShowOriginal: boolean) => void;
  lyricsLayerOrder: LyricLayerKind[];
  setLyricsLayerOrder: (lyricsLayerOrder: LyricLayerKind[]) => void;
  lyricsLayerSizes: Record<LyricLayerKind, LyricsTextSize>;
  setLyricsLayerSize: (kind: LyricLayerKind, size: LyricsTextSize) => void;
  lyricsLead: LyricLeadLayer;
  setLyricsLead: (lyricsLead: LyricLeadLayer) => void;
  lyricsKeepScreenOn: boolean;
  setLyricsKeepScreenOn: (lyricsKeepScreenOn: boolean) => void;
  // Player screen: show the lyrics in place of the cover art.
  playerInlineLyrics: boolean;
  setPlayerInlineLyrics: (playerInlineLyrics: boolean) => void;
  waveformSeekbarEnabled: boolean;
  setWaveformSeekbarEnabled: (waveformSeekbarEnabled: boolean) => void;
  librarySort: LibrarySort;
  setLibrarySort: (librarySort: LibrarySort) => void;
  libraryFilter: LibraryFilter[];
  setLibraryFilter: (libraryFilter: LibraryFilter[]) => void;
  yourPlaylistsSort: YourPlaylistsSort;
  setYourPlaylistsSort: (yourPlaylistsSort: YourPlaylistsSort) => void;
  // Group playlists named "<folder><separator><title>" into folders (issue
  // #224). Off by default so existing libraries don't suddenly regroup.
  playlistFolderDetection: boolean;
  setPlaylistFolderDetection: (enabled: boolean) => void;
  // Matched literally, spaces included: " - " keeps "lo-fi beats" whole.
  playlistFolderSeparator: string;
  setPlaylistFolderSeparator: (separator: string) => void;
  genresSort: GenresSort;
  setGenresSort: (genresSort: GenresSort) => void;
  // Layout (list/grid) chosen on each album-list screen, keyed by a stable
  // screen id. One value per screen so choices don't bleed across screens.
  albumScreenLayouts: Record<string, AlbumScreenLayout>;
  setAlbumScreenLayout: (screenKey: string, layout: AlbumScreenLayout) => void;
  favoritesSort: TrackSortType;
  setFavoritesSort: (favoritesSort: TrackSortType) => void;
  allTracksSort: SongSortType;
  setAllTracksSort: (allTracksSort: SongSortType) => void;
  allAlbumsSort: AlbumSortType;
  setAllAlbumsSort: (allAlbumsSort: AlbumSortType) => void;
  allArtistsSort: ArtistSortType;
  setAllArtistsSort: (allArtistsSort: ArtistSortType) => void;
  downloadsSort: DownloadsSort;
  setDownloadsSort: (downloadsSort: DownloadsSort) => void;
  maxBitRate: number | null;
  setMaxBitRate: (maxBitRate: number | null) => void;
  cellularMaxBitRate: number | null;
  setCellularMaxBitRate: (cellularMaxBitRate: number | null) => void;
  streamingFormat: StreamFormat;
  setStreamingFormat: (streamingFormat: StreamFormat) => void;
  cellularStreamingFormat: CellularStreamFormat;
  setCellularStreamingFormat: (
    cellularStreamingFormat: CellularStreamFormat,
  ) => void;
  downloadsWifiOnly: boolean;
  setDownloadsWifiOnly: (downloadsWifiOnly: boolean) => void;
  streamOverLossyDownloads: boolean;
  setStreamOverLossyDownloads: (streamOverLossyDownloads: boolean) => void;
  streamOverLossyDownloadsOnMobileData: boolean;
  setStreamOverLossyDownloadsOnMobileData: (
    streamOverLossyDownloadsOnMobileData: boolean,
  ) => void;
  // Format offline downloads are stored in, independent of the streaming
  // settings. "raw" downloads the original file; any other value asks the
  // server to transcode, with downloadMaxBitRate as the encode target.
  downloadFormat: StreamFormat;
  setDownloadFormat: (downloadFormat: StreamFormat) => void;
  downloadMaxBitRate: number | null;
  setDownloadMaxBitRate: (downloadMaxBitRate: number | null) => void;
  // Android-only: a Storage Access Framework tree URI the user picked as the
  // destination for offline downloads, or null for the app's private storage.
  // iOS can't persist access to a folder outside the app container (the picker
  // grants session-only access and expo-file-system takes no security-scoped
  // bookmark), so the setting is never offered there and stays null.
  // Changing it only affects *new* downloads: OfflineTrack.path is absolute, so
  // already-downloaded tracks keep playing from wherever they were written.
  downloadLocationUri: string | null;
  setDownloadLocationUri: (downloadLocationUri: string | null) => void;
  // Prefetch cache (issue #163). Speculative copies of upcoming queue tracks,
  // fetched with the *streaming* settings above so a cached track sounds exactly
  // like the stream it replaces. Unrelated to offline downloads, which are
  // user-owned and permanent.
  trackCacheEnabled: boolean;
  setTrackCacheEnabled: (trackCacheEnabled: boolean) => void;
  trackCacheCount: TrackCacheCount;
  setTrackCacheCount: (trackCacheCount: TrackCacheCount) => void;
  trackCacheBudgetMb: TrackCacheBudgetMb;
  setTrackCacheBudgetMb: (trackCacheBudgetMb: TrackCacheBudgetMb) => void;
  // Own setting rather than reusing downloadsWifiOnly: the reported use case is
  // driving through poor reception, which is cellular by definition, so someone
  // restricting permanent downloads to Wi-Fi may well still want prefetch on the
  // road. Off by default all the same — the cache itself is on, but spending
  // someone's data plan on speculative downloads is not a decision an update
  // gets to make for them.
  trackCacheOnCellular: boolean;
  setTrackCacheOnCellular: (trackCacheOnCellular: boolean) => void;
  autoSignOutOnServerUnreachable: boolean;
  setAutoSignOutOnServerUnreachable: (enabled: boolean) => void;
  // Android-only (issue #267): route https traffic through Cronet so servers
  // that advertise HTTP/3 are reached over QUIC. Mirrored to native prefs by
  // services/httpTransport.ts, since routing is decided before JS boots.
  http3Enabled: boolean;
  setHttp3Enabled: (enabled: boolean) => void;
  // Daily automatic backup (issue #262) into a SAF tree the user picked, so
  // Android-only for the same reason as downloadLocationUri. The time is minutes
  // after local midnight. Travels in a backup, and like downloadLocationUri the
  // folder grant doesn't survive onto another device: it shows as unavailable
  // there until re-picked.
  autoBackupEnabled: boolean;
  setAutoBackupEnabled: (enabled: boolean) => void;
  autoBackupMinuteOfDay: number;
  setAutoBackupMinuteOfDay: (minuteOfDay: number) => void;
  autoBackupFolderUri: string | null;
  setAutoBackupFolderUri: (folderUri: string | null) => void;
  // How many automatic backups the folder keeps; older ones are pruned after
  // each run. Clamped to AUTO_BACKUP_KEEP_MIN..MAX.
  autoBackupKeepCount: number;
  setAutoBackupKeepCount: (keepCount: number) => void;
  // Only scan a network file share's library over Wi-Fi. A first scan reads the
  // tag region of every file on the share, which on a large library is a lot of
  // metered data — and unlike playback it isn't something the user asked for at
  // that moment. On by default for the same reason trackCacheOnCellular is off:
  // spending someone's data plan is not a decision the app gets to make.
  scanOnWifiOnly: boolean;
  setScanOnWifiOnly: (enabled: boolean) => void;
  // Offers "Permanently delete" on tracks, albums and artists where the backend
  // can delete files (capabilities.fileDeletion). Off by default and enabled
  // behind a confirmation, so nobody meets a delete action they didn't opt into.
  fileDeletionEnabled: boolean;
  setFileDeletionEnabled: (enabled: boolean) => void;
  // The Search tab looks through every library even while browsing is narrowed
  // to some of them (issue #259: keep singles out of album browsing, but still
  // find them by name). Off by default, which scopes search like everything else.
  searchAllLibraries: boolean;
  setSearchAllLibraries: (enabled: boolean) => void;
  // Re-walk an index-backed library by itself, so files added or removed on a
  // share show up without anyone pressing anything. Cheap by construction: the
  // indexer skips every file whose size and mtime are unchanged, so a sync that
  // finds nothing costs one directory listing per folder and no file reads at
  // all. On by default for that reason — the alternative is a library that
  // silently drifts out of date until the user thinks to rescan.
  autoLibrarySync: boolean;
  setAutoLibrarySync: (enabled: boolean) => void;
  // Floor on how often the automatic sync above may run, in minutes. It's a
  // throttle rather than a schedule: the triggers are foregrounding and
  // reconnecting, and this is what stops a task-switch from re-walking a large
  // share every time.
  autoLibrarySyncIntervalMinutes: number;
  setAutoLibrarySyncIntervalMinutes: (minutes: number) => void;
  // Filenames the scanner accepts as a folder's cover / artist image, most
  // preferred first, as stems without an extension (see
  // services/local/artNames.ts). Empty means "use the defaults" rather than "no
  // sidecar art", so a name added to the defaults in a later release still
  // reaches someone who never opened the editor.
  albumArtNames: string[];
  setAlbumArtNames: (names: string[]) => void;
  artistArtNames: string[];
  setArtistArtNames: (names: string[]) => void;
  replayGainMode: "off" | "track" | "album";
  setReplayGainMode: (mode: "off" | "track" | "album") => void;
  replayGainPreampDb: number;
  setReplayGainPreampDb: (db: number) => void;
  podcastPlaybackRate: number;
  setPodcastPlaybackRate: (podcastPlaybackRate: number) => void;
  endlessPlaybackEnabled: boolean;
  setEndlessPlaybackEnabled: (enabled: boolean) => void;
  // Picks what the app adds to the queue: between the listener's songs, at its
  // end (endlessPlaybackEnabled) and in radio. Off means similar songs, at the
  // end and in radio only.
  queueStyleEnabled: boolean;
  setQueueStyleEnabled: (enabled: boolean) => void;
  queueStyle: QueueStyle;
  /** Picking a style is also asking for it. */
  pickQueueStyle: (style: QueueStyle) => void;
  queueStyleSongsBetween: SongsBetween;
  setQueueStyleSongsBetween: (count: SongsBetween) => void;
  sleepTimerFinishTrack: boolean;
  setSleepTimerFinishTrack: (enabled: boolean) => void;
  sleepTimerLastCustomMinutes: number;
  setSleepTimerLastCustomMinutes: (minutes: number) => void;
  showPlayerAudioQuality: boolean;
  setShowPlayerAudioQuality: (enabled: boolean) => void;
  showPlayerRating: boolean;
  setShowPlayerRating: (enabled: boolean) => void;
  mediaControlsLeft: MediaControlButton | null;
  mediaControlsRight: MediaControlButton | null;
  setMediaControlButton: (
    side: MediaControlSide,
    button: MediaControlButton | null,
  ) => void;
  floatingPlayerAction1: FloatingPlayerAction | null;
  floatingPlayerAction2: FloatingPlayerAction | null;
  setFloatingPlayerAction: (
    slot: FloatingPlayerSlot,
    action: FloatingPlayerAction | null,
  ) => void;
  // See services/playQueueSync.ts.
  queueSyncPriority: "server" | "local" | "off";
  setQueueSyncPriority: (priority: "server" | "local" | "off") => void;
  radioBrowserEnabled: boolean;
  setRadioBrowserEnabled: (enabled: boolean) => void;
  hapticFeedbackEnabled: boolean;
  setHapticFeedbackEnabled: (enabled: boolean) => void;
  swipeLeftAction: SwipeAction;
  setSwipeLeftAction: (swipeLeftAction: SwipeAction) => void;
  // null = derive the "by country" feed from the device locale's region.
  internetRadioCountryCode: string | null;
  setInternetRadioCountryCode: (countryCode: string | null) => void;
  internetRadioFeedTags: string[];
  setInternetRadioFeedTags: (tags: string[]) => void;
  // In-app updater (see services/appUpdate). When on, github builds check
  // GitHub releases on launch. `lastDismissedUpdateVersion` suppresses the
  // "update available" dialog for a version the user tapped "Later" on (still
  // re-prompts for a newer one). `lastUpdateCheckAt` throttles the auto-check
  // (GitHub's 60 req/h unauthenticated limit).
  autoUpdateCheckEnabled: boolean;
  setAutoUpdateCheckEnabled: (enabled: boolean) => void;
  lastDismissedUpdateVersion: string | null;
  setLastDismissedUpdateVersion: (version: string | null) => void;
  lastUpdateCheckAt: number | null;
  setLastUpdateCheckAt: (timestamp: number | null) => void;
  releaseNotificationsEnabled: boolean;
  setReleaseNotificationsEnabled: (enabled: boolean) => void;
  // Set once the Android 13+ permission explanation was answered, either way.
  releaseNotificationsPromptHandled: boolean;
  setReleaseNotificationsPromptHandled: (handled: boolean) => void;
  // Live device orientation + window width, kept in sync by
  // services/orientation.ts. Transient device state (not persisted) — exposed
  // here so any screen can branch its layout on `isWideLayout` without each one
  // subscribing to the dimension/orientation listeners.
  orientation: Orientation;
  windowWidth: number;
  isWideLayout: boolean;
  setOrientation: (orientation: Orientation) => void;
  setWindowWidth: (windowWidth: number) => void;
}

export const useAppBase = create<AppStore>()(
  persist(
    (set) => ({
      locale: null,
      setLocale: (locale: TSupportedLanguages) => {
        i18n.changeLanguage(locale);
        applyZodLocale(locale);
        set({ locale });
      },
      showDrawer: false,
      setShowDrawer: (showDrawer: boolean) => {
        set({ showDrawer });
      },
      showAddTab: false,
      setShowAddTab: (showAddTab: boolean) => {
        set({ showAddTab });
      },
      showEmptyHomeSections: true,
      setShowEmptyHomeSections: (showEmptyHomeSections: boolean) => {
        set({ showEmptyHomeSections });
      },
      hiddenHomeSections: [],
      setHiddenHomeSections: (hiddenHomeSections: string[]) => {
        set({ hiddenHomeSections });
      },
      homeSectionOrder: [],
      setHomeSectionOrder: (homeSectionOrder: string[]) => {
        set({ homeSectionOrder });
      },
      hiddenFeatures: [],
      setFeatureEnabled: (feature: AppFeature, enabled: boolean) => {
        set((state) => {
          if (state.hiddenFeatures.includes(feature) !== enabled) return state;
          return {
            hiddenFeatures: enabled
              ? state.hiddenFeatures.filter((f) => f !== feature)
              : [...state.hiddenFeatures, feature],
          };
        });
      },
      pinFavoritesShortcut: true,
      setPinFavoritesShortcut: (pinFavoritesShortcut: boolean) => {
        set({ pinFavoritesShortcut });
      },
      showShuffleLibraryShortcut: true,
      setShowShuffleLibraryShortcut: (showShuffleLibraryShortcut: boolean) => {
        set({ showShuffleLibraryShortcut });
      },
      homeShortcutsCount: DEFAULT_HOME_SHORTCUTS,
      setHomeShortcutsCount: (homeShortcutsCount: number) => {
        set({
          homeShortcutsCount: clampHomeShortcutsCount(homeShortcutsCount),
        });
      },
      lyricsSource: "all",
      setLyricsSource: (lyricsSource: "off" | "server" | "all") => {
        set({ lyricsSource });
      },
      karaokeEnabled: true,
      setKaraokeEnabled: (karaokeEnabled: boolean) => {
        set({ karaokeEnabled });
      },
      karaokeWordFill: false,
      setKaraokeWordFill: (karaokeWordFill: boolean) => {
        set({ karaokeWordFill });
      },
      lyricsTranslationLang: null,
      setLyricsTranslationLang: (lyricsTranslationLang: string | null) => {
        set({ lyricsTranslationLang });
      },
      lyricsShowTranslation: false,
      setLyricsShowTranslation: (lyricsShowTranslation: boolean) => {
        set({ lyricsShowTranslation });
      },
      lyricsShowPronunciation: false,
      setLyricsShowPronunciation: (lyricsShowPronunciation: boolean) => {
        set({ lyricsShowPronunciation });
      },
      lyricsShowOriginal: true,
      setLyricsShowOriginal: (lyricsShowOriginal: boolean) => {
        set({ lyricsShowOriginal });
      },
      lyricsLayerOrder: LYRIC_LAYER_KINDS,
      setLyricsLayerOrder: (lyricsLayerOrder: LyricLayerKind[]) => {
        set({ lyricsLayerOrder: normalizeLayerOrder(lyricsLayerOrder) });
      },
      lyricsLayerSizes: DEFAULT_LYRIC_LAYER_SIZES,
      setLyricsLayerSize: (kind: LyricLayerKind, size: LyricsTextSize) => {
        set((state) => ({
          lyricsLayerSizes: { ...state.lyricsLayerSizes, [kind]: size },
        }));
      },
      lyricsLead: "original",
      setLyricsLead: (lyricsLead: LyricLeadLayer) => {
        set({ lyricsLead });
      },
      lyricsKeepScreenOn: false,
      setLyricsKeepScreenOn: (lyricsKeepScreenOn: boolean) => {
        set({ lyricsKeepScreenOn });
      },
      playerInlineLyrics: false,
      setPlayerInlineLyrics: (playerInlineLyrics: boolean) => {
        set({ playerInlineLyrics });
      },
      // Off by default: the first play of each track costs a decode, and for a
      // streamed track a one-off download too (see services/waveform).
      waveformSeekbarEnabled: false,
      setWaveformSeekbarEnabled: (waveformSeekbarEnabled: boolean) => {
        set({ waveformSeekbarEnabled });
      },
      librarySort: DEFAULT_LIBRARY_SORT,
      setLibrarySort: (librarySort: LibrarySort) => {
        set({ librarySort });
      },
      libraryFilter: [],
      setLibraryFilter: (libraryFilter: LibraryFilter[]) => {
        set({ libraryFilter });
      },
      yourPlaylistsSort: DEFAULT_YOUR_PLAYLISTS_SORT,
      setYourPlaylistsSort: (yourPlaylistsSort: YourPlaylistsSort) => {
        set({ yourPlaylistsSort });
      },
      playlistFolderDetection: false,
      setPlaylistFolderDetection: (playlistFolderDetection: boolean) => {
        set({ playlistFolderDetection });
      },
      playlistFolderSeparator: DEFAULT_PLAYLIST_FOLDER_SEPARATOR,
      setPlaylistFolderSeparator: (playlistFolderSeparator: string) => {
        if (!playlistFolderSeparator.trim()) return;
        set({ playlistFolderSeparator });
      },
      genresSort: "alphabeticalAsc",
      setGenresSort: (genresSort: GenresSort) => {
        set({ genresSort });
      },
      albumScreenLayouts: {},
      setAlbumScreenLayout: (screenKey: string, layout: AlbumScreenLayout) => {
        set((state) => ({
          albumScreenLayouts: {
            ...state.albumScreenLayouts,
            [screenKey]: layout,
          },
        }));
      },
      favoritesSort: "addedAtAsc",
      setFavoritesSort: (favoritesSort: TrackSortType) => {
        set({ favoritesSort });
      },
      // The whole-library browse is sorted by the backend, so its default is
      // the backend's own order (utils/songSort.ts).
      allTracksSort: DEFAULT_SONG_SORT,
      setAllTracksSort: (allTracksSort: SongSortType) => {
        set({ allTracksSort });
      },
      // Also backend-sorted and paginated, but every backend can order albums
      // (utils/albumSort.ts) — so the default is the order the browse already
      // had rather than a "backend's own" placeholder.
      allAlbumsSort: DEFAULT_ALBUM_SORT,
      setAllAlbumsSort: (allAlbumsSort: AlbumSortType) => {
        set({ allAlbumsSort });
      },
      // Sorted client-side: the artist index comes down whole (utils/artistSort).
      allArtistsSort: DEFAULT_ARTIST_SORT,
      setAllArtistsSort: (allArtistsSort: ArtistSortType) => {
        set({ allArtistsSort });
      },
      downloadsSort: "alphabeticalAsc",
      setDownloadsSort: (downloadsSort: DownloadsSort) => {
        set({ downloadsSort });
      },
      maxBitRate: null,
      setMaxBitRate: (maxBitRate: number | null) => {
        set({ maxBitRate });
      },
      cellularMaxBitRate: null,
      setCellularMaxBitRate: (cellularMaxBitRate: number | null) => {
        set({ cellularMaxBitRate });
      },
      streamingFormat: "raw",
      setStreamingFormat: (streamingFormat: StreamFormat) => {
        set({ streamingFormat });
      },
      cellularStreamingFormat: "same",
      setCellularStreamingFormat: (
        cellularStreamingFormat: CellularStreamFormat,
      ) => {
        set({ cellularStreamingFormat });
      },
      downloadsWifiOnly: false,
      setDownloadsWifiOnly: (downloadsWifiOnly: boolean) => {
        set({ downloadsWifiOnly });
      },
      streamOverLossyDownloads: true,
      setStreamOverLossyDownloads: (streamOverLossyDownloads: boolean) => {
        set({ streamOverLossyDownloads });
      },
      streamOverLossyDownloadsOnMobileData: false,
      setStreamOverLossyDownloadsOnMobileData: (
        streamOverLossyDownloadsOnMobileData: boolean,
      ) => {
        set({ streamOverLossyDownloadsOnMobileData });
      },
      downloadFormat: "raw",
      setDownloadFormat: (downloadFormat: StreamFormat) => {
        set({ downloadFormat });
      },
      downloadMaxBitRate: null,
      setDownloadMaxBitRate: (downloadMaxBitRate: number | null) => {
        set({ downloadMaxBitRate });
      },
      downloadLocationUri: null,
      setDownloadLocationUri: (downloadLocationUri: string | null) => {
        set({ downloadLocationUri });
      },
      trackCacheEnabled: true,
      setTrackCacheEnabled: (trackCacheEnabled: boolean) => {
        set({ trackCacheEnabled });
      },
      trackCacheCount: 5,
      setTrackCacheCount: (trackCacheCount: TrackCacheCount) => {
        set({ trackCacheCount });
      },
      trackCacheBudgetMb: 500,
      setTrackCacheBudgetMb: (trackCacheBudgetMb: TrackCacheBudgetMb) => {
        set({ trackCacheBudgetMb });
      },
      trackCacheOnCellular: false,
      setTrackCacheOnCellular: (trackCacheOnCellular: boolean) => {
        set({ trackCacheOnCellular });
      },
      autoSignOutOnServerUnreachable: false,
      setAutoSignOutOnServerUnreachable: (enabled: boolean) => {
        set({ autoSignOutOnServerUnreachable: enabled });
      },
      http3Enabled: false,
      setHttp3Enabled: (enabled: boolean) => {
        set({ http3Enabled: enabled });
      },
      autoBackupEnabled: false,
      setAutoBackupEnabled: (enabled: boolean) => {
        set({ autoBackupEnabled: enabled });
      },
      autoBackupMinuteOfDay: 3 * 60,
      setAutoBackupMinuteOfDay: (minuteOfDay: number) => {
        set({ autoBackupMinuteOfDay: minuteOfDay });
      },
      autoBackupFolderUri: null,
      setAutoBackupFolderUri: (folderUri: string | null) => {
        set({ autoBackupFolderUri: folderUri });
      },
      autoBackupKeepCount: AUTO_BACKUP_KEEP_DEFAULT,
      setAutoBackupKeepCount: (keepCount: number) => {
        set({
          autoBackupKeepCount: Math.min(
            AUTO_BACKUP_KEEP_MAX,
            Math.max(AUTO_BACKUP_KEEP_MIN, Math.round(keepCount)),
          ),
        });
      },
      scanOnWifiOnly: true,
      setScanOnWifiOnly: (enabled: boolean) => {
        set({ scanOnWifiOnly: enabled });
      },
      fileDeletionEnabled: false,
      setFileDeletionEnabled: (enabled: boolean) => {
        set({ fileDeletionEnabled: enabled });
      },
      searchAllLibraries: false,
      setSearchAllLibraries: (enabled: boolean) => {
        set({ searchAllLibraries: enabled });
      },
      autoLibrarySync: true,
      setAutoLibrarySync: (enabled: boolean) => {
        set({ autoLibrarySync: enabled });
      },
      autoLibrarySyncIntervalMinutes: 30,
      setAutoLibrarySyncIntervalMinutes: (minutes: number) => {
        set({ autoLibrarySyncIntervalMinutes: minutes });
      },
      albumArtNames: [],
      setAlbumArtNames: (albumArtNames: string[]) => {
        set({ albumArtNames });
      },
      artistArtNames: [],
      setArtistArtNames: (artistArtNames: string[]) => {
        set({ artistArtNames });
      },
      replayGainMode: "off",
      setReplayGainMode: (replayGainMode: "off" | "track" | "album") => {
        set({ replayGainMode });
      },
      replayGainPreampDb: 0,
      setReplayGainPreampDb: (replayGainPreampDb: number) => {
        set({ replayGainPreampDb });
      },
      podcastPlaybackRate: 1,
      setPodcastPlaybackRate: (podcastPlaybackRate: number) => {
        set({
          podcastPlaybackRate: clampPodcastPlaybackRate(podcastPlaybackRate),
        });
      },
      endlessPlaybackEnabled: false,
      setEndlessPlaybackEnabled: (endlessPlaybackEnabled: boolean) => {
        set({ endlessPlaybackEnabled });
      },
      queueStyleEnabled: false,
      setQueueStyleEnabled: (queueStyleEnabled) => set({ queueStyleEnabled }),
      queueStyle: "similar",
      pickQueueStyle: (queueStyle) =>
        set({ queueStyle, queueStyleEnabled: true }),
      queueStyleSongsBetween: 1,
      setQueueStyleSongsBetween: (queueStyleSongsBetween) =>
        set({ queueStyleSongsBetween }),
      sleepTimerFinishTrack: false,
      setSleepTimerFinishTrack: (sleepTimerFinishTrack: boolean) => {
        set({ sleepTimerFinishTrack });
      },
      sleepTimerLastCustomMinutes: 90,
      setSleepTimerLastCustomMinutes: (sleepTimerLastCustomMinutes: number) => {
        set({ sleepTimerLastCustomMinutes });
      },
      showPlayerAudioQuality: true,
      setShowPlayerAudioQuality: (showPlayerAudioQuality: boolean) => {
        set({ showPlayerAudioQuality });
      },
      showPlayerRating: false,
      setShowPlayerRating: (showPlayerRating: boolean) => {
        set({ showPlayerRating });
      },
      mediaControlsLeft: "seekBackward",
      mediaControlsRight: "seekForward",
      setMediaControlButton: (side, button) => {
        set((state) => {
          const [mediaControlsLeft, mediaControlsRight] = pickSlot(
            [state.mediaControlsLeft, state.mediaControlsRight],
            side === "left" ? "first" : "second",
            button,
          );
          return { mediaControlsLeft, mediaControlsRight };
        });
      },
      floatingPlayerAction1: "cast",
      floatingPlayerAction2: "favorite",
      setFloatingPlayerAction: (slot, action) => {
        set((state) => {
          const [floatingPlayerAction1, floatingPlayerAction2] = pickSlot(
            [state.floatingPlayerAction1, state.floatingPlayerAction2],
            slot === 1 ? "first" : "second",
            action,
          );
          return { floatingPlayerAction1, floatingPlayerAction2 };
        });
      },
      queueSyncPriority: "off",
      setQueueSyncPriority: (queueSyncPriority: "server" | "local" | "off") => {
        set({ queueSyncPriority });
      },
      radioBrowserEnabled: true,
      setRadioBrowserEnabled: (enabled: boolean) => {
        set({ radioBrowserEnabled: enabled });
      },
      hapticFeedbackEnabled: true,
      setHapticFeedbackEnabled: (enabled: boolean) => {
        set({ hapticFeedbackEnabled: enabled });
      },
      swipeLeftAction: "addToQueue",
      setSwipeLeftAction: (swipeLeftAction: SwipeAction) => {
        set({ swipeLeftAction });
      },
      internetRadioCountryCode: null,
      setInternetRadioCountryCode: (
        internetRadioCountryCode: string | null,
      ) => {
        set({ internetRadioCountryCode });
      },
      internetRadioFeedTags: DEFAULT_INTERNET_RADIO_FEED_TAGS,
      setInternetRadioFeedTags: (internetRadioFeedTags: string[]) => {
        set({ internetRadioFeedTags });
      },
      autoUpdateCheckEnabled: true,
      setAutoUpdateCheckEnabled: (autoUpdateCheckEnabled: boolean) => {
        set({ autoUpdateCheckEnabled });
      },
      lastDismissedUpdateVersion: null,
      setLastDismissedUpdateVersion: (
        lastDismissedUpdateVersion: string | null,
      ) => {
        set({ lastDismissedUpdateVersion });
      },
      lastUpdateCheckAt: null,
      setLastUpdateCheckAt: (lastUpdateCheckAt: number | null) => {
        set({ lastUpdateCheckAt });
      },
      releaseNotificationsEnabled: true,
      setReleaseNotificationsEnabled: (
        releaseNotificationsEnabled: boolean,
      ) => {
        set({ releaseNotificationsEnabled });
      },
      releaseNotificationsPromptHandled: false,
      setReleaseNotificationsPromptHandled: (
        releaseNotificationsPromptHandled: boolean,
      ) => {
        set({ releaseNotificationsPromptHandled });
      },
      orientation: Orientation.PORTRAIT_UP,
      windowWidth: Dimensions.get("window").width,
      isWideLayout: isWideLayout(Dimensions.get("window").width),
      setOrientation: (orientation: Orientation) => {
        set({ orientation });
      },
      setWindowWidth: (windowWidth: number) => {
        set({
          windowWidth,
          isWideLayout: isWideLayout(windowWidth),
        });
      },
    }),
    {
      name: "app",
      version: 4,
      storage: createJSONStorage(() => zustandStorage),
      // v0 persisted libraryFilter as a single string (or null); it is now a
      // multi-select array. Wrap an existing selection into a one-element array.
      migrate: (persisted, version) => {
        const state = persisted as Partial<AppStore> & {
          libraryFilter?: LibraryFilter | LibraryFilter[] | null;
          mediaControlsLayout?: string;
        };
        if (version < 1) {
          state.libraryFilter =
            typeof state.libraryFilter === "string"
              ? [state.libraryFilter]
              : [];
        }
        // v1 defaulted autoSignOutOnServerUnreachable to true; the default is
        // now off, and persisted true was almost always the old default rather
        // than a deliberate choice — reset it so unreachable behaves like
        // offline unless the user re-enables auto sign-out.
        if (version < 2) {
          state.autoSignOutOnServerUnreachable = false;
        }
        // v2 stored one of five fixed media notification layouts; each side is
        // now picked on its own.
        if (version < 3) {
          const layout =
            LEGACY_MEDIA_CONTROLS_LAYOUTS[
              state.mediaControlsLayout ?? "seek"
            ] ?? LEGACY_MEDIA_CONTROLS_LAYOUTS.seek;
          [state.mediaControlsLeft, state.mediaControlsRight] = layout;
          delete state.mediaControlsLayout;
        }
        // v3 turned translations off by clearing the language; showing them is
        // now its own setting, so hiding them keeps the language.
        if (version < 4) {
          state.lyricsShowTranslation = state.lyricsTranslationLang != null;
        }
        return state as AppStore;
      },
      partialize: (state) =>
        Object.fromEntries(
          Object.entries(state).filter(
            ([key]) =>
              ![
                "showDrawer",
                "orientation",
                "windowWidth",
                "isWideLayout",
              ].includes(key),
          ),
        ),
    },
  ),
);

const useApp = createSelectors(useAppBase);

export default useApp;
