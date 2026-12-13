import {
  absAuthor,
  absAuthors,
  absBook,
  absCollection,
  absCollections,
  absContinueListening,
  absDeleteBook,
  absFilterData,
  absMoreLikeThis,
  absReadBooks,
  absRecentlyAdded,
  absSearch,
  absSeries,
  absSeriesPage,
  absShelves,
  isAudiobookshelfSource,
} from "@/services/audiobooks/audiobookshelf";
import {
  type AudiobookSource,
  audiobookSourceOf,
  nativeAudiobookId,
} from "@/services/audiobooks/ids";
import {
  isJellyfinAudiobookSource,
  jellyfinAuthor,
  jellyfinAuthors,
  jellyfinBook,
  jellyfinCollection,
  jellyfinCollections,
  jellyfinContinueListening,
  jellyfinDeleteBook,
  jellyfinFavorites,
  jellyfinFilterData,
  jellyfinMoreLikeThis,
  jellyfinReadBooks,
  jellyfinRecentlyAdded,
  jellyfinSearch,
  jellyfinSetFavorite,
  jellyfinShelves,
} from "@/services/audiobooks/jellyfin";
import {
  type BrowseCursor,
  compareBooks,
  compareNames,
  mergeWindows,
  settleSources,
  uniqueSorted,
} from "@/services/audiobooks/merge";
import type {
  AuthorDetail,
  AuthorSummary,
  BookDetail,
  BookSummary,
  BookWindow,
  BrowseQuery,
  CollectionDetail,
  CollectionSummary,
  FilterData,
  SearchResults,
  SeriesDetail,
  Shelf,
} from "@/services/audiobooks/types";
import {
  audiobookCoverUrl,
  authorImageUrl,
} from "@/services/audiobookshelf/keys";
import { artworkUrl } from "@/services/jellyfin/streaming";
import { getIsEffectivelyOnline, getIsOnline } from "@/services/network";
import useAudiobookshelf, {
  isAudiobookshelfConnected,
} from "@/stores/audiobookshelf";

// The audiobook library as one: every operation asks each source that is set up
// and combines the answers, so a book's server only matters to the code that
// talks to it.

export { isAudiobookshelfSource, isJellyfinAudiobookSource };

export function audiobookSources(): AudiobookSource[] {
  const sources: AudiobookSource[] = [];
  if (isAudiobookshelfSource()) sources.push("audiobookshelf");
  if (isJellyfinAudiobookSource()) sources.push("jellyfin");
  return sources;
}

export function hasAudiobookSource(): boolean {
  return audiobookSources().length > 0;
}

/** Whether a book's server can be asked for it right now. */
export function isAudiobookServerReachable(id: string): boolean {
  return audiobookSourceOf(id) === "jellyfin"
    ? getIsEffectivelyOnline()
    : getIsOnline() && isAudiobookshelfConnected();
}

// Jellyfin is the music server, so it is skipped while that is out of reach
// rather than left to time out next to an Audiobookshelf answer. On its own it
// is still asked, so the request fails the way any other on that server would.
function reachableSources(): AudiobookSource[] {
  const sources = audiobookSources();
  const reachable = sources.filter(
    (source) => source !== "jellyfin" || getIsEffectivelyOnline(),
  );
  return reachable.length > 0 ? reachable : sources;
}

function fromEach<T>(
  run: Partial<Record<AudiobookSource, () => Promise<T>>>,
): Promise<T[]> {
  return settleSources(
    reachableSources()
      .map((source) => run[source]?.())
      .filter((task): task is Promise<T> => !!task),
  );
}

export function audiobookCoverUri(
  id: string | undefined,
  width = 400,
): string | undefined {
  if (!id) return undefined;
  if (audiobookSourceOf(id) === "jellyfin") {
    return artworkUrl(nativeAudiobookId(id), width) || undefined;
  }
  const { serverUrl } = useAudiobookshelf.getState();
  return serverUrl ? audiobookCoverUrl(serverUrl, id, width) : undefined;
}

export function audiobookAuthorImageUri(id: string): string | undefined {
  if (audiobookSourceOf(id) === "jellyfin") {
    return artworkUrl(nativeAudiobookId(id), 400) || undefined;
  }
  const { serverUrl } = useAudiobookshelf.getState();
  return serverUrl ? authorImageUrl(serverUrl, id) : undefined;
}

export async function getShelves(source: AudiobookSource): Promise<Shelf[]> {
  return source === "jellyfin" ? jellyfinShelves() : absShelves();
}

export function getBook(id: string): Promise<BookDetail> {
  return audiobookSourceOf(id) === "jellyfin" ? jellyfinBook(id) : absBook(id);
}

export async function browseBooks(
  query: BrowseQuery,
  cursor: BrowseCursor | null,
  count: number,
): Promise<{ books: BookSummary[]; cursor: BrowseCursor; done: boolean }> {
  const start: BrowseCursor =
    cursor ??
    Object.fromEntries(reachableSources().map((source) => [source, 0]));
  const reads = (Object.keys(start) as AudiobookSource[]).map(
    async (source) => {
      const offset = start[source] ?? 0;
      const window =
        source === "jellyfin"
          ? await jellyfinReadBooks(query, offset, count)
          : await absReadBooks(query, offset, count);
      return [source, window] as const;
    },
  );
  const windows = Object.fromEntries(await settleSources(reads)) as Partial<
    Record<AudiobookSource, BookWindow>
  >;
  const merged = mergeWindows(
    windows,
    start,
    compareBooks(query.sort, query.desc),
    count,
  );
  // A source that failed this page is asked again from where it was, rather
  // than dropped (which would end the list early and look complete).
  for (const source of Object.keys(start) as AudiobookSource[]) {
    if (!windows[source]) merged.cursor[source] = start[source];
  }
  return { ...merged, done: Object.keys(merged.cursor).length === 0 };
}

const byName = <T extends { name: string }>(items: T[]) =>
  items.sort((a, b) => compareNames(a.name, b.name));

export async function getAuthors(): Promise<AuthorSummary[]> {
  const lists = await fromEach({
    audiobookshelf: absAuthors,
    jellyfin: jellyfinAuthors,
  });
  return byName(lists.flat());
}

export function getAuthor(id: string): Promise<AuthorDetail> {
  return audiobookSourceOf(id) === "jellyfin"
    ? jellyfinAuthor(id)
    : absAuthor(id);
}

// Series come from Audiobookshelf alone: Jellyfin has none for audiobooks.
export function getSeriesPage(page: number, limit: number) {
  return absSeriesPage(page, limit);
}

export function getSeries(id: string): Promise<SeriesDetail> {
  return absSeries(id);
}

export async function getCollections(): Promise<CollectionSummary[]> {
  const lists = await fromEach({
    audiobookshelf: absCollections,
    jellyfin: jellyfinCollections,
  });
  return byName(lists.flat());
}

export function getCollection(id: string): Promise<CollectionDetail> {
  return audiobookSourceOf(id) === "jellyfin"
    ? jellyfinCollection(id)
    : absCollection(id);
}

export async function getFilterData(): Promise<FilterData> {
  const lists = await fromEach({
    audiobookshelf: absFilterData,
    jellyfin: jellyfinFilterData,
  });
  return {
    genres: uniqueSorted(lists.flatMap((data) => data.genres)),
    narrators: uniqueSorted(lists.flatMap((data) => data.narrators)),
  };
}

export async function searchAudiobooks(term: string): Promise<SearchResults> {
  const results = await fromEach({
    audiobookshelf: () => absSearch(term),
    jellyfin: () => jellyfinSearch(term),
  });
  return {
    books: results.flatMap((r) => r.books),
    series: results.flatMap((r) => r.series),
    authors: byName(results.flatMap((r) => r.authors)),
  };
}

const MORE_LIKE_THIS_LIMIT = 20;

export async function getMoreLikeThis(
  book: BookDetail,
): Promise<BookSummary[]> {
  const candidates =
    book.source === "jellyfin"
      ? await jellyfinMoreLikeThis(book)
      : await absMoreLikeThis(book);
  const seen = new Set([book.id]);
  return candidates
    .filter((candidate) => {
      if (seen.has(candidate.id)) return false;
      seen.add(candidate.id);
      return true;
    })
    .slice(0, MORE_LIKE_THIS_LIMIT);
}

export async function getContinueListening(
  limit: number,
): Promise<BookSummary[]> {
  const lists = await fromEach({
    audiobookshelf: absContinueListening,
    jellyfin: () => jellyfinContinueListening(limit),
  });
  return lists
    .flat()
    .sort((a, b) => (b.progress?.updatedAt ?? 0) - (a.progress?.updatedAt ?? 0))
    .slice(0, limit);
}

export async function getRecentlyAdded(limit: number): Promise<BookSummary[]> {
  const lists = await fromEach({
    audiobookshelf: () => absRecentlyAdded(limit),
    jellyfin: () => jellyfinRecentlyAdded(limit),
  });
  return lists
    .flat()
    .sort((a, b) => (b.addedAt ?? 0) - (a.addedAt ?? 0))
    .slice(0, limit);
}

/** Server-side favorites (Jellyfin's); Audiobookshelf's live on the device. */
export async function getServerFavorites(): Promise<{
  books: BookSummary[];
  authors: AuthorSummary[];
}> {
  if (!isJellyfinAudiobookSource()) return { books: [], authors: [] };
  return jellyfinFavorites();
}

export async function setServerFavorite(id: string, favorite: boolean) {
  await jellyfinSetFavorite(id, favorite);
}

export async function deleteAudiobook(id: string, deleteFiles: boolean) {
  if (audiobookSourceOf(id) === "jellyfin") await jellyfinDeleteBook(id);
  else await absDeleteBook(id, deleteFiles);
}
