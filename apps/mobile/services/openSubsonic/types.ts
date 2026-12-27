export interface AlbumID3 {
  artist?: string;
  artistId?: string;
  coverArt?: string;
  created: Date;
  duration: number;
  genres?: Genre[];
  id: string;
  name: string;
  playCount?: number;
  songCount: number;
  starred?: Date;
  year?: number;
  discTitles?: DiscTitle[];
  displayArtist?: string;
  isCompilation?: boolean;
  musicBrainzId?: string;
  originalReleaseDate?: { day: number; month: number; year: number };
  played?: Date;
  recordLabels?: { name: string }[];
  releaseDate?: { day: number; month: number; year: number };
  releaseTypes?: string[];
  sortName?: string;
  userRating?: number;
  version?: string;
  artists?: { id: string; name: string }[];
}

export interface DiscTitle {
  disc: number;
  title?: string;
  coverArt?: string;
}

export interface AlbumInfo {
  largeImageUrl?: string;
  lastFmUrl?: string;
  mediumImageUrl?: string;
  musicBrainzId?: string;
  notes?: string;
  smallImageUrl?: string;
}

export interface AlbumList {
  album?: Child[];
}

export interface AlbumList2 {
  album?: AlbumID3[];
}

export interface AlbumWithSongsID3 extends AlbumID3 {
  song?: Child[];
}

export interface Artist {
  artistImageUrl?: string;
  averageRating?: number;
  id: string;
  name: string;
  starred?: Date;
  userRating?: number;
}

export interface ArtistID3 {
  albumCount: number;
  artistImageUrl?: string;
  coverArt?: string;
  id: string;
  name: string;
  starred?: Date;
  musicBrainzId?: string;
  userRating?: number;
}

export interface ArtistInfo extends ArtistInfoBase {
  similarArtist?: Artist[];
}

export interface ArtistInfo2 extends ArtistInfoBase {
  similarArtist?: ArtistID3[];
}

export interface ArtistInfoBase {
  biography?: string;
  largeImageUrl?: string;
  lastFmUrl?: string;
  mediumImageUrl?: string;
  musicBrainzId?: string;
  smallImageUrl?: string;
}

export interface ArtistsID3 {
  ignoredArticles: string;
  index?: IndexID3[];
}

export interface ArtistWithAlbumsID3 extends ArtistID3 {
  album?: AlbumID3[];
}

export interface AudioTrack {
  id: string;
  languageCode?: string;
  name?: string;
}

export type AverageRating = number;

export interface Bookmark {
  changed: Date;
  comment?: string;
  created: Date;
  position: number;
  username: string;
  entry: Child;
}

export interface Bookmarks {
  bookmark?: Bookmark[];
}

export interface Captions {
  id: string;
  name?: string;
}

export interface ChatMessage {
  message: string;
  time: number;
  username: string;
}

export interface ChatMessages {
  chatMessage?: ChatMessage[];
}

export interface Child {
  album?: string;
  albumId?: string;
  artist?: string;
  artistId?: string;
  averageRating?: number;
  bitRate?: number;
  bookmarkPosition?: number;
  contentType?: string;
  coverArt?: string;
  created?: Date;
  discNumber?: number;
  duration?: number;
  genre?: string;
  groupings?: string;
  id: string;
  isDir: boolean;
  isVideo?: boolean;
  modified?: Date;
  originalHeight?: number;
  originalWidth?: number;
  parent?: string;
  path?: string;
  playCount?: number;
  size?: number;
  starred?: Date;
  suffix?: string;
  title: string;
  track?: number;
  transcodedContentType?: string;
  transcodedSuffix?: string;
  type?: MediaType;
  userRating?: number;
  year?: number;
  mediaType?: string;
  channelCount?: number;
  samplingRate?: number;
  played?: Date;
  genres?: { name: string }[];
  replayGain?: {
    trackGain?: number;
    albumGain?: number;
    trackPeak?: number;
    albumPeak?: number;
    baseGain?: number;
    fallbackGain?: number;
  };
  artists?: { id: string; name: string }[];
  albumArtists?: { id: string; name: string }[];
  name?: string;
  musicBrainzId?: string;
  sortName?: string;
  explicitStatus?: "explicit" | "clean" | "";
  displayAlbumArtist?: string;
  displayComposer?: string;
  contributors?: Contributor[];
  works?: Work[];
  movements?: Movement[];
  bpm?: number;
  comment?: string;
  moods?: string[];
}

export interface Contributor {
  role: string;
  subRole?: string;
  artist: { id: string; name: string };
}

export interface Work {
  name: string;
  musicBrainzId?: string;
}

export interface Movement {
  name: string;
  number?: number;
  count?: number;
}

export interface Directory {
  averageRating?: number;
  id: string;
  name: string;
  parent?: string;
  playCount?: number;
  starred?: Date;
  userRating?: number;
  child?: Child[];
}

export interface Error {
  code: number;
  message?: string;
}

export interface Genre {
  value: string;
  // Absent when the list comes from Navidrome's native per-library endpoint,
  // which doesn't expose counts (see services/navidrome/genres.ts).
  albumCount?: number;
  songCount?: number;
}

export interface Genres {
  genre?: Genre[];
}

export interface Index {
  name: string;
  artist?: Artist[];
}

export interface IndexID3 {
  name: string;
  artist?: ArtistID3[];
}
export interface Indexes {
  ignoredArticles: string;
  lastModified: number;
  child?: Child[];
  index?: Index[];
  shortcut?: Artist[];
}

export interface InternetRadioStation {
  homePageUrl?: string;
  id: string;
  name: string;
  streamUrl: string;
}

export interface InternetRadioStations {
  internetRadioStation?: InternetRadioStation[];
}

export interface JukeboxPlaylist extends JukeboxStatus {
  entry?: Child[];
}

export interface JukeboxStatus {
  currentIndex: number;
  gain: number;
  playing: boolean;
  position?: number;
}

export interface License {
  email?: string;
  licenseExpires?: Date;
  trialExpires?: Date;
  valid: boolean;
}

export interface Lyrics {
  artist?: string;
  title?: string;
  value?: string;
}

export type MediaType = "music" | "podcast" | "audiobook" | "video";

export interface MusicFolder {
  id: number | string;
  name?: string;
}

export interface MusicFolders {
  musicFolder?: MusicFolder[];
}

export interface NewestPodcasts {
  episode?: PodcastEpisode[];
}

export interface NowPlaying {
  entry?: NowPlayingEntry[];
}

export interface NowPlayingEntry extends Child {
  minutesAgo: number;
  playerId: number;
  playerName?: string;
  username: string;
}

export interface Playlist {
  changed: Date;
  comment?: string;
  coverArt?: string;
  created: Date;
  duration: number;
  id: string;
  name: string;
  owner?: string;
  public?: boolean;
  songCount: number;
  allowedUser?: string[];
  // OpenSubsonic: the signed-in user can't change this playlist's tracks
  // (someone else's, or a smart playlist).
  readonly?: boolean;
  // OpenSubsonic: only set on smart playlists, for when they next re-evaluate.
  validUntil?: string;
}

export interface Playlists {
  playlist?: Playlist[];
}

export interface PlaylistWithSongs extends Playlist {
  entry?: Child[];
}

export interface PlayQueue {
  changed: Date;
  changedBy: string;
  current?: number | string; // string in navidrome
  position?: number;
  username: string;
  entry?: Child[];
}

export interface PodcastChannel {
  coverArt?: string;
  description?: string;
  errorMessage?: string;
  id: string;
  originalImageUrl?: string;
  status: PodcastStatus;
  title?: string;
  url: string;
  episode?: PodcastEpisode[];
  // Not part of the Subsonic spec — populated by the local backend from the
  // feed's <itunes:author> (see services/podcastFeed.ts). Undefined elsewhere.
  author?: string;
}

export interface PodcastEpisode extends Child {
  channelId: string;
  description?: string;
  publishDate?: Date;
  status: PodcastStatus;
  streamId?: string;
}

export interface Podcasts {
  channel?: PodcastChannel[];
}

export type PodcastStatus =
  | "new"
  | "downloading"
  | "completed"
  | "error"
  | "deleted"
  | "skipped";

export interface BaseResponse {
  status: ResponseStatus;
  version: string;
  type: string;
  serverVersion: string;
}

export type ResponseStatus = "ok" | "failed";

export interface ScanStatus {
  count?: number;
  scanning: boolean;
  elapsedTime?: number;
  folderCount?: number;
  lastScan?: string;
  scanType?: "quick";
}

export interface SearchResult {
  offset: number;
  totalHits: number;
  match?: Child[];
}

export interface SearchResult2 {
  album?: Child[];
  artist?: Artist[];
  song?: Child[];
}

export interface SearchResult3 {
  album?: AlbumID3[];
  artist?: ArtistID3[];
  song?: Child[];
}

export interface Share {
  created: Date;
  description?: string;
  expires?: Date;
  id: string;
  lastVisited?: Date;
  url: string;
  username: string;
  visitCount: number;
  entry?: Child[];
}

export interface Shares {
  share?: Share[];
}

export interface SimilarSongs {
  song?: Child[];
}

export interface SimilarSongs2 {
  song?: Child[];
}

// OpenSubsonic `sonicSimilarity` extension (Navidrome v0.62.0 + a similarity
// plugin such as AudioMuse-AI). Each match wraps a Child with a normalized
// similarity score (1.0 identical … 0.0 most different, -1 unsupported).
export interface SonicMatch {
  entry: Child;
  similarity?: number;
}

export interface SonicSimilarTracks {
  sonicMatch?: SonicMatch[];
}

export interface Songs {
  song?: Child[];
}

export interface Starred {
  album?: Child[];
  artist?: Artist[];
  song?: Child[];
}

export interface Starred2 {
  album?: AlbumID3[];
  artist?: ArtistID3[];
  song?: Child[];
}

export interface TopSongs {
  song?: Child[];
}

export interface User {
  adminRole: boolean;
  avatarLastChanged?: Date;
  commentRole: boolean;
  coverArtRole: boolean;
  downloadRole: boolean;
  email?: string;
  jukeboxRole: boolean;
  maxBitRate?: number;
  playlistRole: boolean;
  podcastRole: boolean;
  scrobblingEnabled: boolean;
  settingsRole: boolean;
  shareRole: boolean;
  streamRole: boolean;
  uploadRole: boolean;
  username: string;
  videoConversionRole: boolean;
  folder?: number[];
}

export type UserRating = number;

export interface Users {
  user?: User[];
}

export type Version = string;

export interface VideoConversion {
  audioTrackId?: number;
  bitRate?: number;
  id: string;
}

export interface VideoInfo {
  id: string;
  audioTrack?: AudioTrack[];
  captions?: Captions[];
  conversion?: VideoConversion[];
}

export interface Videos {
  video?: Child[];
}

export interface OpenSubsonicExtensions {
  name: string;
  versions: number[];
}

// OpenSubsonic Extensions

export interface StructuredLyrics {
  lang: string;
  synced: boolean;
  line: Line[];
  displayArtist?: string;
  displayTitle?: string;
  offset?: number;
  kind?: string;
  agents?: Agent[];
  cueLine?: CueLine[];
}

export interface Line {
  value: string;
  start?: number;
}

export interface LyricCue {
  start: number;
  end?: number;
  byteStart: number;
  byteEnd: number;
  value: string;
}

export interface CueLine {
  index: number;
  start?: number;
  end?: number;
  value: string;
  agentId?: string;
  cue?: LyricCue[];
}

export interface Agent {
  id: string;
  role: string;
  name?: string;
}

// Result of an existence probe over a set of track ids. An id the server
// answered for lands in `present`; one the server explicitly reported as
// missing lands in `gone`. An id whose probe failed for any other reason (a
// transport error, a 5xx) appears in NEITHER — "unknown" is not "deleted", and
// callers must not prune on it.
export interface SongsExistResult {
  present: string[];
  gone: string[];
}
