import {
  keepPreviousData,
  type UseQueryResult,
  useInfiniteQuery,
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import {
  closeAudiobookServerSession,
  setAudiobookFinished,
} from "@/services/audiobookPlayback";
import {
  type AudiobookSource,
  audiobookSourceOf,
  isJellyfinAudiobookId,
  nativeAudiobookId,
} from "@/services/audiobooks/ids";
import {
  browseBooks,
  deleteAudiobook,
  getAuthor,
  getAuthors,
  getBook,
  getCollection,
  getCollections,
  getFilterData,
  getMoreLikeThis,
  getSeries,
  getSeriesPage,
  getServerFavorites,
  getShelves,
  searchAudiobooks,
  setServerFavorite,
} from "@/services/audiobooks/index";
import { refreshJellyfinAudiobookLibraries } from "@/services/audiobooks/jellyfin";
import { type BrowseCursor, mergeShelves } from "@/services/audiobooks/merge";
import type {
  AuthorSummary,
  BookDetail,
  BookProgress,
  BookSummary,
  BrowseQuery,
  Shelf,
} from "@/services/audiobooks/types";
import { getMe } from "@/services/audiobookshelf/auth";
import {
  audiobookCoverUrl,
  authorImageUrl,
} from "@/services/audiobookshelf/keys";
import { artworkUrl } from "@/services/jellyfin/streaming";
import { useAudiobookProgressBase } from "@/stores/audiobookProgress";
import useAudiobookshelf, { type AbsFavorite } from "@/stores/audiobookshelf";
import { useAuthBase, useCurrentAuthScope } from "@/stores/auth";
import { useJellyfinAudiobooksBase } from "@/stores/jellyfinAudiobooks";

const STALE_TIME = 1000 * 60 * 2;
const PAGE_SIZE = 50;
const MIN_QUERY_LENGTH = 2;

/**
 * Keys every query on the accounts behind it, so another account's books never
 * show. Audiobookshelf runs on its own host, unrelated to the music server that
 * drives react-query's onlineManager, so with it in the mix queries always run
 * (see hooks/tidarr/networkMode.ts); Jellyfin alone follows the music server.
 */
function useSources() {
  const absUrl = useAudiobookshelf((s) => s.serverUrl);
  const absUser = useAudiobookshelf((s) => s.userId);
  const absConnected = useAudiobookshelf((s) => s.isConnected);
  const absLibrary = useAudiobookshelf((s) => s.libraryId);
  const isJellyfin = useAuthBase((s) => s.serverType === "jellyfin");
  const scope = useCurrentAuthScope();
  const jellyfinLibraries = useJellyfinAudiobooksBase((s) => s.libraries);
  return useMemo(() => {
    const sources: AudiobookSource[] = [];
    const abs = absConnected && !!absUrl && !!absLibrary;
    const jellyfin = isJellyfin && jellyfinLibraries.length > 0;
    if (abs) sources.push("audiobookshelf");
    if (jellyfin) sources.push("jellyfin");
    return {
      sources,
      key: [
        "audiobooks",
        abs ? `${absUrl}|${absUser}|${absLibrary}` : null,
        jellyfin
          ? `${scope}|${jellyfinLibraries.map((l) => l.id).join(",")}`
          : null,
      ] as const,
      absKey: ["abs", absUrl, absUser] as const,
      enabled: sources.length > 0,
      networkMode: abs ? ("always" as const) : ("online" as const),
    };
  }, [
    absConnected,
    absUrl,
    absUser,
    absLibrary,
    isJellyfin,
    scope,
    jellyfinLibraries,
  ]);
}

export function useAudiobookSources(): AudiobookSource[] {
  return useSources().sources;
}

export function useAudiobooksReady(): boolean {
  return useSources().enabled;
}

/** Re-checks which Jellyfin libraries hold audiobooks while the server is Jellyfin. */
export function useJellyfinAudiobookLibraries() {
  const isJellyfin = useAuthBase((s) => s.serverType === "jellyfin");
  const scope = useCurrentAuthScope();
  return useQuery({
    queryKey: ["audiobooks", "jellyfinLibraries", scope],
    queryFn: refreshJellyfinAudiobookLibraries,
    enabled: isJellyfin && !!scope,
    staleTime: 1000 * 60 * 10,
  });
}

export type ProgressOf = (book: {
  id: string;
  progress?: BookProgress;
}) => BookProgress | undefined;

function useAbsMe() {
  const { absKey, sources } = useSources();
  return useQuery({
    queryKey: [...absKey, "me"],
    queryFn: getMe,
    enabled: sources.includes("audiobookshelf"),
    networkMode: "always",
    staleTime: 1000 * 30,
  });
}

/**
 * Listening progress of a book: whichever is newest of the server's reading
 * (Audiobookshelf's per-user list, or the one a Jellyfin listing carries) and
 * what this device recorded (playback in progress, or listening not sent yet).
 */
export function useBookProgress(): ProgressOf {
  const { data } = useAbsMe();
  const local = useAudiobookProgressBase((s) => s.positions);
  const absProgress = useMemo(() => {
    const map = new Map<string, BookProgress>();
    for (const progress of data?.mediaProgress ?? []) {
      if (progress.episodeId) continue;
      map.set(progress.libraryItemId, {
        progress: progress.progress,
        currentTime: progress.currentTime,
        duration: progress.duration,
        isFinished: progress.isFinished,
        updatedAt: progress.lastUpdate,
      });
    }
    return map;
  }, [data]);
  return useCallback(
    (book) => {
      const server = absProgress.get(book.id) ?? book.progress;
      const position = local[book.id];
      if (!position || (server && server.updatedAt > position.updatedAt)) {
        return server;
      }
      return {
        progress:
          position.duration > 0 ? position.currentTime / position.duration : 0,
        currentTime: position.currentTime,
        duration: position.duration,
        isFinished: position.isFinished,
        updatedAt: position.updatedAt,
      };
    },
    [absProgress, local],
  );
}

export function useAudiobookShelves() {
  const { sources, key, networkMode } = useSources();
  const progressOf = useBookProgress();
  const combine = useCallback(
    (results: UseQueryResult<Shelf[]>[]) => {
      const failed = results.filter((result) => result.error);
      return {
        shelves: mergeShelves(
          results.flatMap((result) => (result.data ? [result.data] : [])),
          progressOf,
        ),
        isLoading:
          results.length > 0 && results.every((result) => result.isLoading),
        error:
          failed.length > 0 && failed.length === results.length
            ? failed[0].error
            : null,
      };
    },
    [progressOf],
  );
  return useQueries({
    queries: sources.map((source) => ({
      queryKey: [...key, "shelves", source],
      queryFn: () => getShelves(source),
      networkMode,
      staleTime: STALE_TIME,
    })),
    combine,
  });
}

export function useAudiobook(id: string | undefined) {
  const { key, sources, networkMode } = useSources();
  return useQuery({
    queryKey: [...key, "book", id],
    queryFn: () => getBook(id as string),
    enabled: !!id && sources.includes(audiobookSourceOf(id)),
    networkMode: isJellyfinAudiobookId(id) ? "online" : networkMode,
    staleTime: STALE_TIME,
  });
}

export function useAudiobookBrowse(query: BrowseQuery) {
  const { key, enabled, networkMode } = useSources();
  return useInfiniteQuery({
    queryKey: [...key, "browse", query],
    queryFn: ({ pageParam }) => browseBooks(query, pageParam, PAGE_SIZE),
    initialPageParam: null as BrowseCursor | null,
    getNextPageParam: (last) => (last.done ? undefined : last.cursor),
    enabled,
    networkMode,
    staleTime: STALE_TIME,
  });
}

export function useAudiobookSeriesList() {
  const { key, sources } = useSources();
  return useInfiniteQuery({
    queryKey: [...key, "series"],
    queryFn: ({ pageParam }) => getSeriesPage(pageParam, PAGE_SIZE),
    initialPageParam: 0,
    getNextPageParam: (last, pages) =>
      last.hasMore ? pages.length : undefined,
    enabled: sources.includes("audiobookshelf"),
    networkMode: "always",
    staleTime: STALE_TIME,
  });
}

export function useAudiobookSeries(id: string | undefined) {
  const { key, sources } = useSources();
  return useQuery({
    queryKey: [...key, "series", id],
    queryFn: () => getSeries(id as string),
    enabled: !!id && sources.includes(audiobookSourceOf(id)),
    networkMode: "always",
    staleTime: STALE_TIME,
  });
}

export function useAudiobookAuthors() {
  const { key, enabled, networkMode } = useSources();
  return useQuery({
    queryKey: [...key, "authors"],
    queryFn: getAuthors,
    enabled,
    networkMode,
    staleTime: STALE_TIME,
  });
}

export function useAudiobookAuthor(id: string | undefined) {
  const { key, sources, networkMode } = useSources();
  return useQuery({
    queryKey: [...key, "author", id],
    queryFn: () => getAuthor(id as string),
    enabled: !!id && sources.includes(audiobookSourceOf(id)),
    networkMode: isJellyfinAudiobookId(id) ? "online" : networkMode,
    staleTime: STALE_TIME,
  });
}

export function useAudiobookCollections() {
  const { key, enabled, networkMode } = useSources();
  return useQuery({
    queryKey: [...key, "collections"],
    queryFn: getCollections,
    enabled,
    networkMode,
    staleTime: 1000 * 60 * 10,
  });
}

export function useAudiobookCollection(id: string | undefined) {
  const { key, sources, networkMode } = useSources();
  return useQuery({
    queryKey: [...key, "collection", id],
    queryFn: () => getCollection(id as string),
    enabled: !!id && sources.includes(audiobookSourceOf(id)),
    networkMode: isJellyfinAudiobookId(id) ? "online" : networkMode,
    staleTime: STALE_TIME,
  });
}

export function useAudiobookFilterData() {
  const { key, enabled, networkMode } = useSources();
  return useQuery({
    queryKey: [...key, "filterData"],
    queryFn: getFilterData,
    enabled,
    networkMode,
    staleTime: 1000 * 60 * 10,
  });
}

export function useAudiobookSearch(term: string) {
  const { key, enabled, networkMode } = useSources();
  const trimmed = term.trim();
  const searchable = trimmed.length >= MIN_QUERY_LENGTH;
  return useQuery({
    queryKey: [...key, "search", trimmed],
    queryFn: () => searchAudiobooks(trimmed),
    enabled: enabled && searchable,
    networkMode,
    staleTime: 1000 * 60 * 5,
    placeholderData: searchable ? keepPreviousData : undefined,
  });
}

export function useAudiobookMoreLikeThis(book: BookDetail | undefined) {
  const { key, networkMode } = useSources();
  return useQuery({
    queryKey: [...key, "moreLikeThis", book?.id],
    queryFn: () => getMoreLikeThis(book as BookDetail),
    enabled: !!book,
    networkMode: book?.source === "jellyfin" ? "online" : networkMode,
    staleTime: STALE_TIME,
  });
}

interface ServerFavorites {
  books: BookSummary[];
  authors: AuthorSummary[];
}

export function useAudiobookServerFavorites() {
  const { key, sources } = useSources();
  return useQuery({
    queryKey: [...key, "favorites"],
    queryFn: getServerFavorites,
    enabled: sources.includes("jellyfin"),
    staleTime: STALE_TIME,
  });
}

export type ServerFavoriteEntry =
  | { kind: "book"; entry: BookSummary }
  | { kind: "author"; entry: AuthorSummary };

/** Toggles a Jellyfin favorite, showing the change before the server answers. */
export function useToggleServerFavorite() {
  const queryClient = useQueryClient();
  const { key } = useSources();
  return useMutation({
    mutationFn: async ({
      favorite,
      target,
    }: {
      target: ServerFavoriteEntry;
      favorite: boolean;
    }) => {
      if (target.kind === "book")
        await closeAudiobookServerSession(target.entry.id);
      await setServerFavorite(target.entry.id, favorite);
    },
    onMutate: async ({ target, favorite }) => {
      const favoritesKey = [...key, "favorites"];
      await queryClient.cancelQueries({ queryKey: favoritesKey });
      const previous = queryClient.getQueryData<ServerFavorites>(favoritesKey);
      const current = previous ?? { books: [], authors: [] };
      const list = target.kind === "book" ? "books" : "authors";
      const without = current[list].filter((e) => e.id !== target.entry.id);
      queryClient.setQueryData<ServerFavorites>(favoritesKey, {
        ...current,
        [list]: favorite ? [target.entry, ...without] : without,
      });
      return { previous, favoritesKey };
    },
    onError: (_error, _vars, context) => {
      if (context)
        queryClient.setQueryData(context.favoritesKey, context.previous);
    },
    onSettled: (_data, _error, _vars, context) => {
      if (context)
        void queryClient.invalidateQueries({ queryKey: context.favoritesKey });
    },
  });
}

export function useSetAudiobookFinished() {
  return useMutation({
    mutationFn: ({ itemId, finished }: { itemId: string; finished: boolean }) =>
      setAudiobookFinished(itemId, finished),
    networkMode: "always",
  });
}

export function useDeleteAudiobook() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      itemId,
      deleteFiles,
    }: {
      itemId: string;
      deleteFiles: boolean;
    }) => deleteAudiobook(itemId, deleteFiles),
    networkMode: "always",
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["audiobooks"] });
      void queryClient.invalidateQueries({ queryKey: ["abs"] });
    },
  });
}

export function useAudiobookCoverUri(
  itemId: string | undefined,
  width = 400,
): string | undefined {
  const absUrl = useAudiobookshelf((s) => s.serverUrl);
  if (!itemId) return undefined;
  if (isJellyfinAudiobookId(itemId)) {
    return artworkUrl(nativeAudiobookId(itemId), width) || undefined;
  }
  return absUrl ? audiobookCoverUrl(absUrl, itemId, width) : undefined;
}

export function useAudiobookAuthorImageUri(
  authorId: string,
  hasImage: boolean,
): string | undefined {
  const absUrl = useAudiobookshelf((s) => s.serverUrl);
  if (!hasImage) return undefined;
  if (isJellyfinAudiobookId(authorId)) {
    return artworkUrl(nativeAudiobookId(authorId), 400) || undefined;
  }
  return absUrl ? authorImageUrl(absUrl, authorId) : undefined;
}

export type FavoriteTarget = Omit<AbsFavorite, "addedAt">;

/**
 * Whether something is a favorite, and the switch for it: Jellyfin's are the
 * server's own, Audiobookshelf's (which has none) live on this device.
 */
export function useAudiobookFavorite(target: FavoriteTarget) {
  const jellyfin = isJellyfinAudiobookId(target.id) && target.kind !== "series";
  const local = useAudiobookshelf((s) =>
    s.favorites.some((f) => f.kind === target.kind && f.id === target.id),
  );
  const toggleLocal = useAudiobookshelf((s) => s.toggleFavorite);
  const { data } = useAudiobookServerFavorites();
  const { mutate } = useToggleServerFavorite();
  if (!jellyfin) {
    return { isFavorite: local, toggle: () => toggleLocal(target) };
  }
  const list = target.kind === "book" ? data?.books : data?.authors;
  const isFavorite = !!list?.some((entry) => entry.id === target.id);
  const toggle = () =>
    mutate({
      favorite: !isFavorite,
      target:
        target.kind === "book"
          ? {
              kind: "book",
              entry: {
                id: target.id,
                source: "jellyfin",
                title: target.name,
                author: target.subtitle ?? "",
                hasCover: true,
              },
            }
          : {
              kind: "author",
              entry: {
                id: target.id,
                source: "jellyfin",
                name: target.name,
                hasImage: true,
              },
            },
    });
  return { isFavorite, toggle };
}
