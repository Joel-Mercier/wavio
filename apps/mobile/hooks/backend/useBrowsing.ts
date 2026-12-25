import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useCapabilities } from "@/hooks/useCapabilities";
import {
  getAlbum,
  getAlbumInfo,
  getAlbumInfo2,
  getArtist,
  getArtistAppearances,
  getArtistInfo,
  getArtistInfo2,
  getArtistSongCount,
  getArtistSongs,
  getArtists,
  getGenres,
  getIndexes,
  getMusicDirectory,
  getMusicFolders,
  getSimilarSongs,
  getSimilarSongs2,
  getSong,
  getVideoInfo,
  getVideos,
} from "@/services/backend/browsing";
import type { LastFmSeed } from "@/services/lastFm/recommendations";
import { isNotFoundError } from "@/services/notFound";
import { fetchSimilarSongs } from "@/services/similarSongs";
import { fetchTopSongs } from "@/services/topSongs";
import { useCurrentMusicFolderIds } from "@/stores/musicFolders";
import { useServerExtensionsBase } from "@/stores/serverExtensions";

export const useMusicFolders = () => {
  return useQuery({
    queryKey: ["musicFolders"],
    queryFn: () => {
      return getMusicFolders();
    },
  });
};

export const useAlbum = (id: string) => {
  const query = useQuery({
    queryKey: ["album", id],
    queryFn: () => {
      return getAlbum(id);
    },
    refetchOnMount: "always",
    // A deleted album won't come back on a retry; the screen says it's gone.
    retry: (failureCount, error) => !isNotFoundError(error) && failureCount < 3,
  });

  return query;
};

export const useAlbumInfo = (id: string) => {
  const { extendedMetadata } = useCapabilities();
  const query = useQuery({
    queryKey: ["albumInfo", id],
    queryFn: () => {
      return getAlbumInfo(id);
    },
    enabled: !!id && extendedMetadata,
  });

  return query;
};

export const useAlbumInfo2 = (id: string) => {
  const { extendedMetadata } = useCapabilities();
  const query = useQuery({
    queryKey: ["albumInfo2", id],
    queryFn: () => {
      return getAlbumInfo2(id);
    },
    enabled: !!id && extendedMetadata,
  });

  return query;
};

export const useArtist = (id: string, options?: { enabled?: boolean }) => {
  const query = useQuery({
    queryKey: ["artist", id],
    queryFn: () => {
      return getArtist(id);
    },
    enabled: !!id && options?.enabled !== false,
    refetchOnMount: "always",
  });

  return query;
};

export const useArtistAppearances = (
  id: string,
  params: { name?: string; musicFolderIds?: string[] },
) => {
  return useQuery({
    queryKey: ["artistAppearances", id, params],
    queryFn: () => {
      return getArtistAppearances(id, params);
    },
    enabled: !!id && !!params.name,
  });
};

// Paged, and never persisted (":infinite" keys are skipped by the query
// persister): a compilation artist's full list runs to tens of thousands of
// tracks.
export const useInfiniteArtistSongs = (id: string) => {
  return useInfiniteQuery({
    queryKey: ["artistSongs:infinite", id],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => {
      return getArtistSongs(id, { cursor: pageParam });
    },
    getNextPageParam: (lastPage) => lastPage.nextCursor,
    enabled: !!id,
  });
};

export const useArtistSongCount = (id: string) => {
  return useQuery({
    queryKey: ["artistSongCount", id],
    queryFn: () => getArtistSongCount(id),
    enabled: !!id,
    refetchOnMount: "always",
  });
};

export const useArtistInfo = (id: string) => {
  const { extendedMetadata } = useCapabilities();
  const query = useQuery({
    queryKey: ["artistInfo", id],
    queryFn: () => {
      return getArtistInfo(id);
    },
    enabled: !!id && extendedMetadata,
  });

  return query;
};

export const useArtistInfo2 = (
  id: string,
  params: { count?: number; includeNotPresent?: boolean },
) => {
  const { extendedMetadata } = useCapabilities();
  const query = useQuery({
    queryKey: ["artistInfo2", id, params],
    queryFn: () => {
      return getArtistInfo2(id, params);
    },
    enabled: !!id && extendedMetadata,
  });

  return query;
};

export const useArtists = (
  params: { musicFolderIds?: string[] },
  options?: { enabled?: boolean },
) => {
  const query = useQuery({
    queryKey: ["artists", params],
    queryFn: () => {
      return getArtists(params);
    },
    enabled: options?.enabled,
  });

  return query;
};

export const useIndexes = (params: {
  musicFolderIds?: string[];
  ifModifiedSince?: number;
}) => {
  const query = useQuery({
    queryKey: ["indexes", params],
    queryFn: () => {
      return getIndexes(params);
    },
  });

  return query;
};

export const useGenres = (
  params: { musicFolderIds?: string[] } = {},
  options?: { enabled?: boolean },
) => {
  const query = useQuery({
    queryKey: ["genres", params],
    queryFn: () => {
      return getGenres(params);
    },
    enabled: options?.enabled,
  });

  return query;
};

export const useMusicDirectory = (id: string) => {
  const query = useQuery({
    queryKey: ["musicDirectory", id],
    queryFn: () => {
      return getMusicDirectory(id);
    },
    enabled: !!id,
  });

  return query;
};

export const useSong = (id: string, options?: { enabled?: boolean }) => {
  const query = useQuery({
    queryKey: ["song", id],
    queryFn: () => {
      return getSong(id);
    },
    enabled: !!id && (options?.enabled ?? true),
  });

  return query;
};

export const useSimilarSongs = (id: string, params: { count?: number }) => {
  const query = useQuery({
    queryKey: ["similarSongs", id, params],
    queryFn: () => {
      return getSimilarSongs(id, params);
    },
  });

  return query;
};

export const useSimilarSongs2 = (id: string, params: { count?: number }) => {
  const query = useQuery({
    queryKey: ["similarSongs2", id, params],
    queryFn: () => {
      return getSimilarSongs2(id, params);
    },
  });

  return query;
};

// Returns a flat Child[] of similar songs, preferring the sonicSimilarity
// extension when available and falling back to Last.fm (see
// services/similarSongs.ts). The extension flag is part of the query key so
// results refetch when switching to a server with a different capability.
//
// `seed` is the track's own name/artist, needed only by the Last.fm tier, which
// identifies a track by name rather than by server id. It is not in the key: the
// id already pins which track this is, and a caller that happens to know the
// artist must not get a second cache entry for the same row.
export const useSimilarTracks = (
  id: string,
  params: { count?: number },
  seed?: LastFmSeed,
) => {
  const hasSonicSimilarity = useServerExtensionsBase((s) =>
    s.hasExtension("sonicSimilarity"),
  );
  const musicFolderIds = useCurrentMusicFolderIds();
  return useQuery({
    queryKey: [
      "similarTracks",
      id,
      params,
      hasSonicSimilarity,
      musicFolderIds ?? null,
    ],
    queryFn: () => fetchSimilarSongs(id, params.count, seed),
    enabled: !!id,
  });
};

// Returns a flat Child[] of an artist's top songs, resolved by artist id where
// the server supports it and by display name otherwise (see
// services/topSongs.ts).
//
// The key never depends on that support, only on whether the caller holds an
// id: `hasExtension` reads a non-persisted store that stays empty until an
// online extensions fetch lands, so a capability-derived key would be written
// under the id offline and read under the name — an artist screen opened
// offline would find nothing and render empty for good. Entries are persisted
// for 7 days (config/queryClient.ts), so id callers orphan their name-keyed
// entries once on upgrade; that costs at most one offline session per artist.
// The "topSongs" prefix is what STARRED_AFFECTED_KEYS invalidates, so it stays
// first on both shapes.
export const useTopSongs = (
  artist: string,
  { count, id }: { count?: number; id?: string },
) => {
  const capabilities = useCapabilities();
  const hasTopSongsByArtistId = useServerExtensionsBase((s) =>
    s.hasExtension("topSongsByArtistId"),
  );
  const byId =
    !!id && (capabilities.topSongsByArtistId || hasTopSongsByArtistId);
  return useQuery({
    queryKey: id
      ? ["topSongs", { id, count }]
      : ["topSongs", artist, { count }],
    queryFn: () => fetchTopSongs({ id, name: artist, count }),
    enabled: byId || !!artist,
  });
};

export const useVideoInfo = (id: string) => {
  const query = useQuery({
    queryKey: ["videoInfo", id],
    queryFn: () => {
      return getVideoInfo(id);
    },
  });

  return query;
};

export const useVideos = () => {
  const query = useQuery({
    queryKey: ["videos"],
    queryFn: () => {
      return getVideos();
    },
  });

  return query;
};
