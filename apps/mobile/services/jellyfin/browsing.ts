import axios, { type AxiosRequestConfig } from "axios";
import jellyfinApiInstance, {
  MUSIC_ARTIST_ITEM_TYPES,
} from "@/services/jellyfin/index";
import {
  mapBaseItemToAlbum,
  mapBaseItemToAlbumWithSongs,
  mapBaseItemToArtist,
  mapBaseItemToArtistWithAlbums,
  mapBaseItemToChild,
  mapJellyfinGenre,
  mapMusicFolder,
} from "@/services/jellyfin/mappers";
import type {
  BaseItemDto,
  JellyfinItemsResult,
} from "@/services/jellyfin/types";
import { fakeEnvelope } from "@/services/jellyfin/unsupported";
import type {
  AlbumID3,
  AlbumInfo,
  AlbumWithSongsID3,
  ArtistID3,
  ArtistInfo,
  ArtistInfo2,
  ArtistsID3,
  ArtistWithAlbumsID3,
  Child,
  Genres,
  Indexes,
  MusicFolders,
  SimilarSongs,
  SimilarSongs2,
  SongsExistResult,
  SonicSimilarTracks,
  TopSongs,
} from "@/services/openSubsonic/types";
import { buildArtistIndex } from "@/services/pinyinIndex";
import { useAuthBase } from "@/stores/auth";

const COMMON_FIELDS =
  "DateCreated,Genres,GenreItems,Path,MediaSources,UserData,ProviderIds,ParentId,AlbumPrimaryImageTag,ChildCount,ProductionYear";

function userId(): string {
  return useAuthBase.getState().jellyfinUserId ?? "";
}

// A single item lookup by id. `notFoundIsExpected` because the id can be stale
// (deleted item, library re-scanned, an id restored from the persisted query
// cache): the caller still fails, but a 404 there is a data state, not an app
// bug — and reporting it opened one Sentry Issue per item id.
function fetchItem(id: string) {
  return jellyfinApiInstance.get<BaseItemDto>(
    `/Users/${userId()}/Items/${id}`,
    {
      params: { Fields: COMMON_FIELDS },
      notFoundIsExpected: true,
    } as AxiosRequestConfig & { notFoundIsExpected?: boolean },
  );
}

async function fetchItems(
  params: Record<string, string | number | boolean | undefined>,
  // Set for an id-scoped child browse (album/artist/directory contents): a
  // stale/invalid parent id then resolves to an empty result instead of an
  // error (Jellyfin answers 400 or 404), mirroring the Subsonic code-70
  // folderScopedRequest handling. Don't set it for top-level list/search calls,
  // where a 400 is a real request bug.
  opts: { notFoundIsExpected?: boolean } = {},
): Promise<JellyfinItemsResult> {
  try {
    const rsp = await jellyfinApiInstance.get<JellyfinItemsResult>("/Items", {
      params: {
        UserId: userId(),
        Recursive: true,
        Fields: COMMON_FIELDS,
        ...params,
      },
      // Read by the response interceptor to skip reporting the expected 400/404.
      notFoundIsExpected: opts.notFoundIsExpected,
    } as AxiosRequestConfig & { notFoundIsExpected?: boolean });
    return rsp.data;
  } catch (error) {
    if (
      opts.notFoundIsExpected &&
      axios.isAxiosError(error) &&
      (error.response?.status === 400 || error.response?.status === 404)
    ) {
      return { Items: [] };
    }
    throw error;
  }
}

export const getMusicFolders = async () => {
  // `/Library/MediaFolders` requires admin elevation (403 for normal users);
  // `/UserViews` returns the libraries the current user can actually access.
  const rsp = await jellyfinApiInstance.get<JellyfinItemsResult>("/UserViews", {
    params: { UserId: userId() },
  });
  const music = (rsp.data?.Items ?? []).filter(
    (i) => (i as { CollectionType?: string }).CollectionType === "music",
  ) as (BaseItemDto & { CollectionType?: string })[];
  const list: MusicFolders = {
    musicFolder: music.map((m, i) => mapMusicFolder(m, i + 1)),
  };
  return fakeEnvelope({ musicFolders: list });
};

export const getAlbum = async (id: string) => {
  const tracks = await fetchItems(
    {
      ParentId: id,
      IncludeItemTypes: "Audio",
      SortBy: "ParentIndexNumber,IndexNumber,SortName",
    },
    { notFoundIsExpected: true },
  );
  const albumRsp = await fetchItem(id);
  const album: AlbumWithSongsID3 = mapBaseItemToAlbumWithSongs(
    albumRsp.data,
    tracks.Items ?? [],
  );
  return fakeEnvelope({ album });
};

export const getAlbumInfo = async (id: string) => {
  const item = await fetchItem(id);
  const info: AlbumInfo = { notes: item.data?.Overview };
  return fakeEnvelope({ albumInfo: info });
};

export const getAlbumInfo2 = getAlbumInfo;

export const getArtist = async (id: string) => {
  const albums = await fetchItems(
    {
      ArtistIds: id,
      IncludeItemTypes: "MusicAlbum",
      SortBy: "PremiereDate,ProductionYear,SortName",
      SortOrder: "Descending",
    },
    { notFoundIsExpected: true },
  );
  const artistRsp = await fetchItem(id);
  const artist: ArtistWithAlbumsID3 = mapBaseItemToArtistWithAlbums(
    artistRsp.data,
    albums.Items ?? [],
  );
  return fakeEnvelope({ artist });
};

export const getArtistAppearances = async (
  id: string,
  _opts: { name?: string; musicFolderIds?: string[] } = {},
) => {
  const rsp = await fetchItems(
    {
      IncludeItemTypes: "MusicAlbum",
      ContributingArtistIds: id,
      ExcludeItemIds: id,
      SortBy: "PremiereDate,ProductionYear,SortName",
      SortOrder: "Descending",
    },
    { notFoundIsExpected: true },
  );
  const album: AlbumID3[] = (rsp.Items ?? []).map(mapBaseItemToAlbum);
  return fakeEnvelope({ artistAppearances: { album } });
};

// One page of the artist's audio tracks, ordered by album then disc/track
// number. `ArtistIds` is the same filter getArtist uses for the albums, so this
// stays the tracklist of the discography the artist screen shows.
export const getArtistSongs = async (
  id: string,
  { cursor = 0, size = 500 }: { cursor?: number; size?: number } = {},
) => {
  const rsp = await fetchItems(
    {
      IncludeItemTypes: "Audio",
      ArtistIds: id,
      SortBy: "Album,ParentIndexNumber,IndexNumber,SortName",
      SortOrder: "Ascending",
      StartIndex: cursor,
      Limit: size,
    },
    { notFoundIsExpected: true },
  );
  const song: Child[] = (rsp.Items ?? []).map(mapBaseItemToChild);
  const next = cursor + song.length;
  const hasMore =
    song.length > 0 &&
    (rsp.TotalRecordCount == null || next < rsp.TotalRecordCount);
  return fakeEnvelope({
    artistSongs: { song },
    nextCursor: hasMore ? next : undefined,
    total: rsp.TotalRecordCount ?? undefined,
  });
};

export const getArtistInfo = async (id: string) => {
  const item = await fetchItem(id);
  const info: ArtistInfo = { biography: item.data?.Overview };
  return fakeEnvelope({ artistInfo: info });
};

// `includeNotPresent` has no Jellyfin equivalent and is ignored: /Artists/{id}/
// Similar resolves every candidate — including those a remote provider plugin
// suggests — against the local library and drops what it can't find, so an
// artist absent from the library can never come back.
export const getArtistInfo2 = async (
  id: string,
  { count }: { count?: number; includeNotPresent?: boolean },
) => {
  const [item, similar] = await Promise.all([
    fetchItem(id),
    // Best-effort: the biography is the part callers always expect, so a server
    // that can't answer the similarity query costs the row, not the whole
    // screen. `notFoundIsExpected` because that `.catch` resolves it — the
    // interceptor would otherwise report a 404 the caller already absorbed
    // (Sentry WAVIO-Q8).
    jellyfinApiInstance
      .get<JellyfinItemsResult>(`/Artists/${id}/Similar`, {
        params: {
          UserId: userId(),
          Fields: COMMON_FIELDS,
          Limit: count ?? 20,
        },
        notFoundIsExpected: true,
      } as AxiosRequestConfig & { notFoundIsExpected?: boolean })
      .catch(() => null),
  ]);
  const info: ArtistInfo2 = {
    biography: item.data?.Overview,
    musicBrainzId: item.data?.ProviderIds?.MusicBrainzArtist,
    similarArtist: (similar?.data?.Items ?? []).map(mapBaseItemToArtist),
  };
  return fakeEnvelope({ artistInfo2: info });
};

export const getArtists = async ({
  musicFolderIds,
}: {
  musicFolderIds?: string[];
}) => {
  const rsp = await jellyfinApiInstance.get<JellyfinItemsResult>(
    "/Artists/AlbumArtists",
    {
      params: {
        UserId: userId(),
        Recursive: true,
        IncludeItemTypes: MUSIC_ARTIST_ITEM_TYPES,
        ParentId: musicFolderIds?.[0],
        Fields: COMMON_FIELDS,
        SortBy: "SortName",
      },
    },
  );
  const artists: ArtistsID3 = {
    ignoredArticles: "",
    index: buildArtistIndex((rsp.data?.Items ?? []).map(mapBaseItemToArtist)),
  };
  return fakeEnvelope({ artists });
};

export const getGenres = async ({
  musicFolderIds,
}: {
  musicFolderIds?: string[];
} = {}) => {
  const rsp = await jellyfinApiInstance.get<JellyfinItemsResult>(
    "/MusicGenres",
    {
      params: {
        UserId: userId(),
        Fields: "ChildCount",
        ParentId: musicFolderIds?.[0],
      },
    },
  );
  const genres: Genres = {
    genre: (rsp.data?.Items ?? []).map(mapJellyfinGenre),
  };
  return fakeEnvelope({ genres });
};

export const getIndexes = async ({
  musicFolderIds,
}: {
  musicFolderIds?: string[];
  ifModifiedSince?: number;
}) => {
  const artistsRsp = await getArtists({ musicFolderIds });
  const indexes: Indexes = {
    ignoredArticles: "",
    lastModified: Date.now(),
    index: artistsRsp.artists?.index?.map((idx) => ({
      name: idx.name,
      // Index in v1 uses Artist (without ID3), but we can keep ArtistID3 shape
      // — UI consumers tolerate the extra fields.
      artist: idx.artist?.map((a) => ({ id: a.id, name: a.name })) ?? [],
    })),
  };
  return fakeEnvelope({ indexes });
};

export const getMusicDirectory = async (id: string) => {
  // Keep the browse hierarchy (artist -> albums -> tracks) navigable. Artists
  // aren't the filesystem parent of their albums in Jellyfin, so ParentId
  // browsing returns nothing for them — fetch albums by ArtistIds instead.
  // Albums and physical folders do parent their children, so ParentId works.
  const itemRsp = await fetchItem(id);
  const items =
    itemRsp.data?.Type === "MusicArtist"
      ? (
          await fetchItems(
            {
              ArtistIds: id,
              IncludeItemTypes: "MusicAlbum",
              SortBy: "PremiereDate,ProductionYear,SortName",
              SortOrder: "Descending",
            },
            { notFoundIsExpected: true },
          )
        ).Items
      : (
          await jellyfinApiInstance.get<JellyfinItemsResult>("/Items", {
            params: { UserId: userId(), ParentId: id, Fields: COMMON_FIELDS },
          })
        ).data?.Items;
  const child: Child[] = (items ?? []).map((item) => {
    const mapped = mapBaseItemToChild(item);
    return item.IsFolder
      ? { ...mapped, isDir: true, title: item.Name ?? mapped.title }
      : mapped;
  });
  return fakeEnvelope({
    directory: { id, name: itemRsp.data?.Name ?? "", child },
  });
};

export const getPodcastEpisode = async (_id: string) => {
  return fakeEnvelope({ podcastEpisode: undefined });
};

export const getSimilarSongs = async (
  id: string,
  { count }: { count?: number },
) => {
  // Similar songs are optional decoration (they seed endless playback), so a
  // track the server has nothing similar for is a data state — matching the
  // `notFoundIsExpected` on the Subsonic side's getSimilarSongs.
  const rsp = await jellyfinApiInstance.get<JellyfinItemsResult>(
    `/Items/${id}/Similar`,
    {
      params: {
        UserId: userId(),
        Fields: COMMON_FIELDS,
        Limit: count ?? 20,
      },
      notFoundIsExpected: true,
    } as AxiosRequestConfig & { notFoundIsExpected?: boolean },
  );
  const similar: SimilarSongs = {
    song: (rsp.data?.Items ?? []).map(mapBaseItemToChild),
  };
  return fakeEnvelope({ similarSongs: similar });
};

export const getSimilarSongs2 = async (
  id: string,
  opts: { count?: number },
) => {
  const inner = await getSimilarSongs(id, opts);
  const sim2: SimilarSongs2 = { song: inner.similarSongs.song };
  return fakeEnvelope({ similarSongs2: sim2 });
};

type AudioMuseSimilarTrack = {
  item_id: string;
  title?: string;
  author?: string;
  distance?: number;
};

async function hydrateAudioMuseTracks(
  tracks: AudioMuseSimilarTrack[] | undefined,
): Promise<SonicSimilarTracks> {
  const ids = (tracks ?? []).map((track) => track.item_id).filter(Boolean);
  if (ids.length === 0) return { sonicMatch: [] };
  const items = await fetchItems({ Ids: ids.join(",") });
  const byId = new Map((items.Items ?? []).map((item) => [item.Id, item]));
  return {
    sonicMatch: ids
      .map((id) => byId.get(id))
      .filter((item): item is BaseItemDto => !!item)
      .map((item) => ({ entry: mapBaseItemToChild(item) })),
  };
}

// Audio-similarity matches from the AudioMuse-AI plugin's /AudioMuseAI endpoint.
// Reached only when the active Jellyfin server advertises the synthesized
// `sonicSimilarity` extension (see services/jellyfin/system.ts), so this is a
// no-op cost on plugin-less servers. AudioMuse returns just id/title/artist/
// distance, ranked nearest-first, so we hydrate the full BaseItems to build
// proper Child entries (artwork, duration, album) and preserve that ranking.
export const getSonicSimilarTracks = async (
  id: string,
  { count }: { count?: number },
) => {
  const rsp = await jellyfinApiInstance.get<AudioMuseSimilarTrack[]>(
    "/AudioMuseAI/similar_tracks",
    { params: { item_id: id, n: count ?? 20 } },
  );
  const sonicSimilarTracks = await hydrateAudioMuseTracks(rsp.data);
  return fakeEnvelope({ sonicSimilarTracks });
};

// The plugin answers 404 when nothing links the two songs. `max_steps` includes
// both ends, despite its name.
export const findSonicPath = async (
  startSongId: string,
  endSongId: string,
  { count }: { count?: number },
) => {
  const rsp = await jellyfinApiInstance.get<{ path?: AudioMuseSimilarTrack[] }>(
    "/AudioMuseAI/find_path",
    {
      params: {
        start_song_id: startSongId,
        end_song_id: endSongId,
        max_steps: count,
      },
      notFoundIsExpected: true,
    } as AxiosRequestConfig & { notFoundIsExpected?: boolean },
  );
  const sonicPath = await hydrateAudioMuseTracks(rsp.data?.path);
  return fakeEnvelope({ sonicPath });
};

export const getSong = async (id: string) => {
  const rsp = await fetchItem(id);
  const song: Child = mapBaseItemToChild(rsp.data);
  return fakeEnvelope({ song });
};

// A recursive ParentId becomes TopParentIds server-side, even alongside Ids.
export const songIdsInMusicFolders = async (
  ids: string[],
  musicFolderIds: string[],
): Promise<string[]> => {
  const items = await fetchItems({
    Ids: ids.join(","),
    ParentId: musicFolderIds[0],
  });
  return (items.Items ?? []).map((item) => item.Id);
};

// One call hydrates the whole set. /Items?Ids= answers in its own order, so
// re-key by id to give the caller its ranking back; ids Jellyfin no longer knows
// simply drop out.
export const getSongsByIds = async (ids: string[]): Promise<Child[]> => {
  if (ids.length === 0) return [];
  const items = await fetchItems({ Ids: ids.join(",") });
  const byId = new Map((items.Items ?? []).map((item) => [item.Id, item]));
  return ids
    .map((id) => byId.get(id))
    .filter((item): item is BaseItemDto => !!item)
    .map(mapBaseItemToChild);
};

// Same one-call hydration for artists — worth having as its own path because
// getArtist costs *two* requests per artist here (the albums browse plus the
// item itself), which a 12-artist row would turn into 24.
export const getArtistsByIds = async (ids: string[]): Promise<ArtistID3[]> => {
  if (ids.length === 0) return [];
  const items = await fetchItems({
    Ids: ids.join(","),
    IncludeItemTypes: "MusicArtist",
  });
  const byId = new Map((items.Items ?? []).map((item) => [item.Id, item]));
  return ids
    .map((id) => byId.get(id))
    .filter((item): item is BaseItemDto => !!item)
    .map(mapBaseItemToArtist);
};

// Jellyfin filters /Items?Ids= down to what exists, so one call settles the
// whole set: anything it doesn't return is gone. A transport failure throws
// instead, leaving every id unclassified rather than falsely "deleted".
export const songsExist = async (ids: string[]): Promise<SongsExistResult> => {
  if (ids.length === 0) return { present: [], gone: [] };
  const items = await fetchItems({ Ids: ids.join(",") });
  const found = new Set((items.Items ?? []).map((item) => item.Id));
  return {
    present: ids.filter((id) => found.has(id)),
    gone: ids.filter((id) => !found.has(id)),
  };
};

export const getTopSongs = async (
  artist: string,
  { count, id }: { count?: number; id?: string } = {},
) => {
  // Jellyfin has no top-songs endpoint; sorting the artist's tracks by
  // PlayCount is the substitute. `ArtistIds` is the same exact filter getArtist
  // and getArtistSongs use, so prefer it — the `SearchTerm` fallback is a fuzzy
  // text match that can pull in other artists' songs.
  const rsp = await fetchItems(
    {
      IncludeItemTypes: "Audio",
      ...(id ? { ArtistIds: id } : { SearchTerm: artist }),
      // An audio item's SortName is "disc - track - title", so ties (every
      // unplayed song) need their own keys, each with its own order: Jellyfin
      // gives any key past the last listed order the first one, Descending.
      SortBy: "PlayCount,Album,ParentIndexNumber,IndexNumber",
      SortOrder: "Descending,Ascending,Ascending,Ascending",
      Limit: count ?? 50,
    },
    // Only the id form is an id-scoped browse, so only it treats a stale artist
    // id as an empty result; a 400 on the free-text form is a real request bug.
    { notFoundIsExpected: !!id },
  );
  const top: TopSongs = {
    song: (rsp.Items ?? []).map(mapBaseItemToChild),
  };
  return fakeEnvelope({ topSongs: top });
};

export const getVideoInfo = async (_id: string) => {
  return fakeEnvelope({ videoInfo: { id: _id } });
};

export const getVideos = async () => {
  return fakeEnvelope({ videos: { video: [] } });
};
