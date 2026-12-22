import type { AuthMethod } from "@/stores/auth";
import type { ServerType } from "@/stores/servers";

export type BackendCapabilities = {
  sharing: boolean;
  internetRadio: boolean;
  // Podcast channels are available. Only OpenSubsonic hosts them on the server
  // (Subsonic getPodcasts/createPodcastChannel); Navidrome returns 501 for the
  // whole podcast section and Jellyfin has no equivalent, so for those (and the
  // local library) channels are self-hosted on-device in the per-(server,user)
  // SQLite store with feeds parsed on-device. See services/backend/podcasts.ts.
  podcasts: boolean;
  // Podcast subscriptions and listening progress sync through a gPodder
  // server (services/gpodderSync). Only the on-device channels are synced: a
  // Subsonic server's episodes carry no feed or media URL to match on.
  podcastSync: boolean;
  smartPlaylists: boolean;
  bookmarks: boolean;
  setRating: boolean;
  lyricsSynced: boolean;
  adminUsers: boolean;
  // getUsers names every account on the server, so saved accounts it doesn't
  // list can be forgotten. Navidrome's Subsonic getUsers names only the caller;
  // its full list comes from the native API (admins only).
  completeUserList: boolean;
  libraryScan: boolean;
  playlistDescription: boolean;
  replayGain: boolean;
  jukebox: boolean;
  // Tracks resolve to a URL another device on the network can fetch for itself:
  // Chromecast and UPnP/DLNA both hand the receiver a URL and step back. True
  // wherever a server serves the audio over HTTP with the credentials in the URL.
  // False for the index-backed libraries, whose tracks are files on this phone
  // or behind a share's credentials. Not the only casting gate: see
  // hooks/player/useCanCast.ts.
  remoteStreamableUrl: boolean;
  songLists: boolean;
  // A home carousel + "See all" list of the user's globally most-played tracks.
  // Needs a server-side way to sort songs by play count: Jellyfin (Items
  // SortBy=PlayCount), the local library (track_stats.play_count) and Navidrome
  // (native /api/song?_sort=playCount) all provide one; plain OpenSubsonic has
  // no such endpoint (getTopSongs is per-artist only), so it stays off there.
  mostPlayedTracks: boolean;
  // getTopSongs can be resolved from an artist id instead of a display name,
  // which lets it run without first fetching the artist and can't mis-resolve
  // two artists sharing a name. Jellyfin (ArtistIds filter) and the local
  // library (artist_key) always can; on the Subsonic family it is advertised at
  // runtime as the `topSongsByArtistId` extension (Navidrome 0.64+), so the
  // static value stays false and stores/serverExtensions upgrades it — see
  // services/topSongs.ts.
  topSongsByArtistId: boolean;
  // Artist top songs can be ranked by ListenBrainz's worldwide listen counts
  // (services/topSongsPopularity.ts). Off on Navidrome, whose getTopSongs
  // already asks its own agents (Last.fm, Deezer, ListenBrainz).
  topSongsPopularityRanking: boolean;
  // Server-side play queue persistence (Subsonic getPlayQueue/savePlayQueue)
  // used to resume the same queue + position on another device.
  playQueueSync: boolean;
  // Subsonic getNowPlaying — what other users on the server are listening to.
  nowPlaying: boolean;
  // getSimilarSongs — server-computed similar tracks. The on-device library has
  // no recommendation engine, so this is unavailable for local servers.
  similarSongs: boolean;
  // Saving tracks for offline listening. Pointless for the local library, whose
  // files already live on the device (offline mode is disabled for it too).
  offlineDownload: boolean;
  // Extended artist/album metadata — Subsonic getArtistInfo(2)/getAlbumInfo(2)
  // bios, images and similar artists. The on-device library has no such data
  // source, so these queries are skipped (rather than erroring) for local.
  extendedMetadata: boolean;
  // Client-chosen server-side transcoding format. Subsonic/Navidrome honour a
  // `format=` param on /stream (transcoding to the named profile); Jellyfin maps
  // it onto the universal endpoint's AudioCodec/TranscodingContainer. The local
  // library plays files off disk, so it exposes no client-pickable format.
  streamFormatSelection: boolean;
  // On unmetered Wi-Fi, a lossy download of a lossless track gives way to the
  // untouched original (services/playback/streamOverDownload.ts). The rule reads
  // the Subsonic `format=` / `maxBitRate` semantics, so only that family has it.
  streamOverLossyDownload: boolean;
  // Correcting the library's tags from MusicBrainz. Only the on-device library
  // owns its files: Navidrome refuses to write to the music folder by design,
  // and Jellyfin's item-update API edits its own database rather than the files,
  // so neither can be tagged from here. See services/musicbrainz/.
  tagWriting: boolean;
  // A song carries an album artist distinct from its track artist, so sorting a
  // track list by album artist says something the artist sort doesn't. Jellyfin's
  // mapper fills `Child.artist` from AlbumArtist (services/jellyfin/mappers.ts),
  // so there the two sorts would be identical.
  songAlbumArtist: boolean;
  // getGenres returns per-genre song/album counts, so genre lists can be sorted
  // by them. Jellyfin's genre items carry no counts.
  genreCounts: boolean;
  // The server can be asked whether it already scrobbles this user's plays to
  // ListenBrainz, so the app can avoid counting every play twice. Navidrome
  // answers on its native API; Jellyfin answers only for admin sessions (the
  // plugin config endpoint requires elevation), so a `true` here means "worth
  // asking", not "will always get an answer" — see services/listenBrainz/
  // serverState.ts, which treats an unanswered probe as unknown.
  serverScrobbleLinkStatus: boolean;
  // The same question for Last.fm. Separate from the flag above because the
  // two are configured independently: a Navidrome can be linked to one, the
  // other, both or neither, and Jellyfin needs a different plugin installed
  // for each. See services/lastFm/serverState.ts.
  serverLastFmLinkStatus: boolean;
  // A search query is matched against more than the track title, so a
  // `"<artist> <title>"` query can find a song. True on the Subsonic family
  // (the query runs over title/album/artist) and on the local library (whose
  // FTS5 table indexes title/artist/album/album_artist and ANDs the tokens).
  // False on Jellyfin, whose `SearchTerm` matches the item name alone — there
  // such a query returns nothing at all. See services/libraryMatch.ts.
  multiFieldSearch: boolean;
  // A share link can be created transcoded to a chosen format and bitrate.
  // Subsonic createShare has no such parameter; Navidrome's native POST
  // /api/share does, and it needs the native session (see isNavidromeNative).
  shareTranscoding: boolean;
  // Browsing can be narrowed to one of the server's music folders. The local
  // library and network shares list their roots as folders but never filter
  // by them, so there is nothing to pick.
  musicFolderScoping: boolean;
  // Several music folders can be selected at once. Navidrome (0.58+, the
  // release that brought multiple libraries) reads a repeated `musicFolderId`
  // on every folder-scoped endpoint, and `library_id` on its native API. The
  // Subsonic spec takes a single id, and Jellyfin's Items API a single
  // ParentId, so everything else picks one folder or all of them.
  multiMusicFolderSelection: boolean;
  // Media files can be permanently deleted from here. Jellyfin has DELETE
  // /Items (allowed per user and per item, see services/jellyfin/deletion.ts);
  // the index-backed libraries delete through their file source. Subsonic has
  // no delete endpoint, and Navidrome never writes to the music folder.
  fileDeletion: boolean;
  // The whole-library track browse can be ordered server-side. Jellyfin has
  // Items SortBy/SortOrder, the index-backed libraries an ORDER BY, and
  // Navidrome its native `/api/song?_sort=`; plain OpenSubsonic browses through
  // an empty-query search3, which takes no sort parameter. See utils/songSort.ts.
  songListSorting: boolean;
  // Album lists can be served in either direction. getAlbumList2 takes no sort
  // order, so on the Subsonic surface each list type is stuck with one; Jellyfin,
  // the local library and Navidrome's native `/api/album` can reverse it. See
  // utils/albumSort.ts.
  albumListOrder: boolean;
};

const SUBSONIC: BackendCapabilities = {
  sharing: true,
  internetRadio: true,
  podcasts: true,
  podcastSync: false,
  smartPlaylists: false,
  bookmarks: true,
  setRating: true,
  lyricsSynced: true,
  adminUsers: true,
  completeUserList: true,
  libraryScan: true,
  playlistDescription: true,
  replayGain: true,
  jukebox: true,
  remoteStreamableUrl: true,
  // fd0cb8b7 turned this off for the whole family without recording why. The
  // cause was #169: getRandomSongs/getSongsByGenre read their responses off the
  // wrong envelope key, so both sections always came back empty and silently
  // hid themselves. Both endpoints are standard and the envelope keys are now
  // fixed (services/openSubsonic/lists.ts), so this is back on — a server that
  // genuinely lacks them answers 501 or "Method not supported" and gets flipped
  // off per (server, user) via DYNAMIC_CAPABILITY_ENDPOINTS below.
  songLists: true,
  mostPlayedTracks: false,
  // Left false for the whole Subsonic family: the `topSongsByArtistId`
  // extension flips it on per-server at runtime (see services/topSongs.ts).
  topSongsByArtistId: false,
  topSongsPopularityRanking: true,
  playQueueSync: true,
  nowPlaying: true,
  similarSongs: true,
  offlineDownload: true,
  extendedMetadata: true,
  streamFormatSelection: true,
  streamOverLossyDownload: true,
  tagWriting: false,
  songAlbumArtist: true,
  genreCounts: true,
  // Plain Subsonic/OpenSubsonic exposes no way to read a server-side scrobble
  // agent's state, so the app can only offer the user a manual switch.
  serverScrobbleLinkStatus: false,
  serverLastFmLinkStatus: false,
  multiFieldSearch: true,
  shareTranscoding: false,
  musicFolderScoping: true,
  multiMusicFolderSelection: false,
  fileDeletion: false,
  songListSorting: false,
  albumListOrder: false,
};

const NAVIDROME: BackendCapabilities = {
  ...SUBSONIC,
  multiMusicFolderSelection: true,
  smartPlaylists: true,
  // GET /api/listenbrainz/link on the native API reports whether the user has
  // linked a ListenBrainz token server-side.
  serverScrobbleLinkStatus: true,
  // GET /api/lastfm/link is its exact counterpart, and is what Navidrome's own
  // web UI reads to drive its Last.fm scrobbling toggle.
  serverLastFmLinkStatus: true,
  // Navidrome's native REST API can sort songs by play count even though the
  // Subsonic surface can't — served via services/navidrome/songs.ts.
  mostPlayedTracks: true,
  topSongsPopularityRanking: false,
  // Navidrome registers every podcast endpoint as 501 Not Implemented, so
  // podcasts are self-hosted on-device instead (same flow as the local library;
  // see services/backend/podcasts.ts).
  podcasts: true,
  podcastSync: true,
  shareTranscoding: true,
  songListSorting: true,
  albumListOrder: true,
  completeUserList: false,
};

const JELLYFIN: BackendCapabilities = {
  sharing: false,
  internetRadio: false,
  // Jellyfin has no podcast section, so podcasts are self-hosted on-device
  // instead (same flow as the local library; see services/backend/podcasts.ts).
  podcasts: true,
  podcastSync: true,
  smartPlaylists: false,
  bookmarks: false,
  // Jellyfin only exposes thumbs-up/down via Likes; there's no 1-5 numeric
  // rating analogous to Subsonic's userRating.
  setRating: false,
  lyricsSynced: true,
  adminUsers: true,
  completeUserList: true,
  libraryScan: true,
  playlistDescription: false,
  // Jellyfin's BaseItemDto does not expose ReplayGain tags, so client-side
  // gain adjustment has no data to act on.
  replayGain: false,
  jukebox: false,
  remoteStreamableUrl: true,
  songLists: true,
  mostPlayedTracks: true,
  topSongsByArtistId: true,
  topSongsPopularityRanking: true,
  // Jellyfin's getPlayQueue/getNowPlaying adapters are inert stubs, so these
  // sync/social surfaces stay hidden until a real adapter exists.
  playQueueSync: false,
  nowPlaying: false,
  similarSongs: true,
  offlineDownload: true,
  extendedMetadata: true,
  // Jellyfin's /Audio/{id}/universal endpoint transcodes to a client-chosen
  // AudioCodec/TranscodingContainer, so the format picker maps onto it just like
  // Subsonic's `format=` param (see services/jellyfin/streaming.ts).
  streamFormatSelection: true,
  streamOverLossyDownload: false,
  tagWriting: false,
  // Jellyfin maps a song's `artist` from AlbumArtist, so the two are the same
  // value and an album-artist sort would duplicate the artist one.
  songAlbumArtist: false,
  genreCounts: false,
  // jellyfin-plugin-listenbrainz keeps per-user scrobble settings in its plugin
  // configuration, readable only by an admin session.
  serverScrobbleLinkStatus: true,
  // jellyfin-plugin-lastfm does the same, under either of two plugin ids.
  serverLastFmLinkStatus: true,
  // `SearchTerm` matches the item name only, so anything but the bare title
  // comes back empty.
  multiFieldSearch: false,
  shareTranscoding: false,
  musicFolderScoping: true,
  multiMusicFolderSelection: false,
  fileDeletion: true,
  songListSorting: true,
  albumListOrder: true,
};

// On-device library: no remote server, everything is derived from files the
// indexer scans (see `stores/servers.ts` `paths`). Synced lyrics and ReplayGain
// come from extracted tags; song lists and (non-smart) playlists are built
// locally. Play counts/last-played (track_stats) and ratings (local-library
// store) are tracked on-device, so setRating and the play-stats home sections
// work. Internet radio stations and podcasts are self-hosted on-device too: the
// same OpenSubsonic-style create/edit/delete flows persist to SQLite, with
// podcast feeds fetched + parsed on-device (services/podcastFeed.ts). Everything
// else that genuinely needs a remote server — sharing, bookmarks, admin users,
// queue/now-playing sync — is unavailable.
const LOCAL: BackendCapabilities = {
  sharing: false,
  internetRadio: true,
  podcasts: true,
  podcastSync: true,
  smartPlaylists: false,
  bookmarks: false,
  setRating: true,
  lyricsSynced: true,
  adminUsers: false,
  completeUserList: false,
  // The indexer can re-scan the selected source folders on demand.
  libraryScan: true,
  playlistDescription: false,
  replayGain: true,
  jukebox: false,
  remoteStreamableUrl: false,
  songLists: true,
  mostPlayedTracks: true,
  topSongsByArtistId: true,
  topSongsPopularityRanking: true,
  playQueueSync: false,
  nowPlaying: false,
  similarSongs: false,
  offlineDownload: false,
  extendedMetadata: false,
  streamFormatSelection: false,
  streamOverLossyDownload: false,
  // The only backend that owns its files, so the only one that can be tagged.
  tagWriting: true,
  songAlbumArtist: true,
  genreCounts: true,
  // No server at all, so nothing else could be scrobbling these plays — which
  // is exactly why the local library benefits most from app-side scrobbling.
  serverScrobbleLinkStatus: false,
  serverLastFmLinkStatus: false,
  multiFieldSearch: true,
  shareTranscoding: false,
  musicFolderScoping: false,
  multiMusicFolderSelection: false,
  fileDeletion: true,
  songListSorting: true,
  albumListOrder: true,
};

// Network file share (WebDAV): the same on-device index as LOCAL — the indexer
// fills it the same way and every read path is identical — with two deltas that
// follow from the files being remote.
//
// `offlineDownload` is the point of the feature: the files are across a network
// that isn't there on the train, and services/offline/downloadService.ts already
// works from a `{url, headers}` pair, which is exactly what the file source
// produces. `tagWriting` goes off because correcting a tag would mean
// download → retag → re-upload, and an interrupted upload corrupts the user's
// only copy — a v1 risk not worth taking (see issue #157's plan).
//
// `remoteStreamableUrl` stays false even though a WebDAV URL *is* fetchable off
// this device: a Chromecast/UPnP receiver is handed a URL and then talks to it
// alone, with no way to carry the Authorization header the share requires. For
// SMB it's more absolute — the URL is a loopback bridge on this phone, which no
// other device can reach at all.
const NETWORK_SHARE: BackendCapabilities = {
  ...LOCAL,
  offlineDownload: true,
  tagWriting: false,
};

// A few capabilities depend on per-server *config*, not just the server type:
// Navidrome ships sharing and the jukebox disabled by default (returning HTTP
// 501 for their endpoints), and not every OpenSubsonic server hosts podcasts.
// The static matrix above is optimistic for these. The response interceptor
// (services/openSubsonic/index.ts) maps a 501'ing endpoint to the capability it
// gates and flips it off — persisted per (server, user) in
// stores/capabilityOverrides — so the UI stops offering a feature the server
// can't honour.
export const DYNAMIC_CAPABILITY_ENDPOINTS: Record<
  string,
  keyof BackendCapabilities
> = {
  "/rest/getShares": "sharing",
  "/rest/createShare": "sharing",
  "/rest/updateShare": "sharing",
  "/rest/deleteShare": "sharing",
  "/rest/jukeboxControl": "jukebox",
  "/rest/getPodcasts": "podcasts",
  "/rest/getPodcastEpisode": "podcasts",
  "/rest/createPodcastChannel": "podcasts",
  "/rest/deletePodcastChannel": "podcasts",
  "/rest/deletePodcastEpisode": "podcasts",
  "/rest/downloadPodcastEpisode": "podcasts",
  "/rest/getRandomSongs": "songLists",
  "/rest/getSongsByGenre": "songLists",
};

export function getCapabilities(serverType: ServerType): BackendCapabilities {
  switch (serverType) {
    case "jellyfin":
      return JELLYFIN;
    case "navidrome":
      return NAVIDROME;
    case "local":
      return LOCAL;
    case "webdav":
    case "smb":
      return NETWORK_SHARE;
    default:
      return SUBSONIC;
  }
}

export type CapabilitySession = {
  serverType: ServerType;
  authMethod: AuthMethod;
  isAdmin: boolean;
  hasNavidromeNative: boolean;
};

// What Navidrome only offers on its native REST API (`/api/*`), which the
// Subsonic surface has no equivalent for. Kept in one list because the login
// form's API-key notice describes exactly these (components/auth/
// ApiKeyNotice.tsx).
export const NAVIDROME_NATIVE_ONLY = [
  "smartPlaylists",
  "mostPlayedTracks",
  "songListSorting",
  "albumListOrder",
  "shareTranscoding",
  "serverScrobbleLinkStatus",
  "serverLastFmLinkStatus",
] as const satisfies ReadonlyArray<keyof BackendCapabilities>;

export type NavidromeNativeOnlyCapability =
  (typeof NAVIDROME_NATIVE_ONLY)[number];

const NATIVE_ONLY_OFF: Partial<BackendCapabilities> = Object.fromEntries(
  NAVIDROME_NATIVE_ONLY.map((capability) => [capability, false]),
);

/**
 * What the *session*, rather than the server type, rules in or out.
 *
 * A single-sign-on session reaches its server only with the proxy's bearer
 * token in a header, and a Chromecast or UPnP renderer fetches the bare stream
 * URL itself — it would be turned away at the proxy, so it can only cast where
 * this phone relays the stream (services/castRelay.ts). The jukebox is
 * unaffected: the server plays the audio itself.
 *
 * Jellyfin keeps a playlist's description in the item's Overview, which only
 * the admin-only item update (POST /Items/{id}) can write: the playlist
 * endpoint ignores it and a non-admin gets 403, even on their own playlist.
 *
 * A Navidrome session without the native API keeps only what the Subsonic
 * surface can do. An API-key session is always one: Navidrome checks keys on
 * `/rest` only, and its `/auth/login` takes the real password. So is a
 * password session whose native login was refused.
 */
export function sessionCapabilityOverrides({
  serverType,
  authMethod,
  isAdmin,
  hasNavidromeNative,
}: CapabilitySession): Partial<BackendCapabilities> {
  return {
    ...(authMethod === "oidc" ? { remoteStreamableUrl: false } : {}),
    ...(serverType === "jellyfin" && isAdmin
      ? { playlistDescription: true }
      : {}),
    ...(serverType === "navidrome" && !hasNavidromeNative
      ? NATIVE_ONLY_OFF
      : {}),
  };
}

/** The active session's capabilities, outside React. */
export function sessionCapabilities(
  session: CapabilitySession,
): BackendCapabilities {
  return {
    ...getCapabilities(session.serverType),
    ...sessionCapabilityOverrides(session),
  };
}
