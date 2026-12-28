import { dispatch, isNavidromeNative } from "@/services/backend/dispatch";
import * as J from "@/services/jellyfin/browsing";
import * as L from "@/services/local/browsing";
import * as N from "@/services/navidrome/genres";
import * as NS from "@/services/navidrome/songs";
import * as S from "@/services/openSubsonic/browsing";
import type { Child } from "@/services/openSubsonic/types";

export const getMusicFolders = dispatch(
  S.getMusicFolders,
  J.getMusicFolders,
  L.getMusicFolders,
);
export const getAlbum = dispatch(S.getAlbum, J.getAlbum, L.getAlbum);
export const getAlbumInfo = dispatch(S.getAlbumInfo, J.getAlbumInfo);
export const getAlbumInfo2 = dispatch(S.getAlbumInfo2, J.getAlbumInfo2);
export const getArtist = dispatch(S.getArtist, J.getArtist, L.getArtist);
export const getArtistAppearances = dispatch(
  S.getArtistAppearances,
  J.getArtistAppearances,
  L.getArtistAppearances,
);
// Navidrome pages the artist's tracks natively; everything else speaking
// Subsonic pages the getAlbum fan-out by album. The native API answers 401
// without the session captured at login, hence isNavidromeNative.
type ArtistSongsPage = { cursor?: number; size?: number };
type ArtistSongsResult = {
  artistSongs: { song: Child[] };
  nextCursor?: number;
  total?: number;
};
const subsonicGetArtistSongs = (
  id: string,
  page?: ArtistSongsPage,
): Promise<ArtistSongsResult> =>
  isNavidromeNative()
    ? NS.getArtistSongs(id, page)
    : S.getArtistSongs(id, page);
export const getArtistSongs = dispatch(
  subsonicGetArtistSongs,
  J.getArtistSongs,
  L.getArtistSongs,
);
// The server's own count of the artist's songs, from a one-row page. Null where
// no total is reported: the Subsonic fan-out has to load every album to know.
export const getArtistSongCount = dispatch(
  async (id: string): Promise<number | null> =>
    isNavidromeNative()
      ? ((await NS.getArtistSongs(id, { size: 1 })).total ?? null)
      : null,
  async (id: string): Promise<number | null> =>
    (await J.getArtistSongs(id, { size: 1 })).total ?? null,
  async (_id: string): Promise<number | null> => null,
);
export const getArtistInfo = dispatch(S.getArtistInfo, J.getArtistInfo);
export const getArtistInfo2 = dispatch(S.getArtistInfo2, J.getArtistInfo2);
export const getArtists = dispatch(S.getArtists, J.getArtists, L.getArtists);
// Subsonic getGenres has no musicFolderId param, so with a library selected on
// Navidrome the list comes from the native per-library endpoint instead.
// Without the native session (an API-key sign-in) the whole list is the best
// there is: unscoped, but never a 401.
const subsonicGetGenres = (params: { musicFolderIds?: string[] } = {}) =>
  isNavidromeNative() && params.musicFolderIds
    ? N.getGenres(params)
    : S.getGenres();
export const getGenres = dispatch(subsonicGetGenres, J.getGenres, L.getGenres);
export const getIndexes = dispatch(S.getIndexes, J.getIndexes, L.getIndexes);
export const getMusicDirectory = dispatch(
  S.getMusicDirectory,
  J.getMusicDirectory,
  L.getMusicDirectory,
);
export const getPodcastEpisode = dispatch(
  S.getPodcastEpisode,
  J.getPodcastEpisode,
);
export const getSimilarSongs = dispatch(S.getSimilarSongs, J.getSimilarSongs);
export const getSimilarSongs2 = dispatch(
  S.getSimilarSongs2,
  J.getSimilarSongs2,
  L.getSimilarSongs2,
);
export const getSonicSimilarTracks = dispatch(
  S.getSonicSimilarTracks,
  J.getSonicSimilarTracks,
);
export const findSonicPath = dispatch(S.findSonicPath, J.findSonicPath);
export const getSong = dispatch(S.getSong, J.getSong, L.getSong);
export const getSongsByIds = dispatch(
  S.getSongsByIds,
  J.getSongsByIds,
  L.getSongsByIds,
);
export const getArtistsByIds = dispatch(
  S.getArtistsByIds,
  J.getArtistsByIds,
  L.getArtistsByIds,
);
export const songsExist = dispatch(S.songsExist, J.songsExist, L.songsExist);
const subsonicSongIdsInMusicFolders = async (
  ids: string[],
  musicFolderIds: string[],
): Promise<string[] | null> =>
  isNavidromeNative() ? NS.songIdsInLibraries(ids, musicFolderIds) : null;
export const songIdsInMusicFolders = dispatch(
  subsonicSongIdsInMusicFolders,
  J.songIdsInMusicFolders,
  async () => null,
);
export const getTopSongs = dispatch(
  S.getTopSongs,
  J.getTopSongs,
  L.getTopSongs,
);
export const getVideoInfo = dispatch(S.getVideoInfo, J.getVideoInfo);
export const getVideos = dispatch(S.getVideos, J.getVideos);
