import type {
  AuthorDetail,
  AuthorSummary,
  BookDetail,
  BookFilter,
  BookProgress,
  BookSort,
  BookSummary,
  BookWindow,
  BrowseQuery,
  CollectionDetail,
  CollectionSummary,
  FilterData,
  SearchResults,
  SeriesDetail,
  SeriesRef,
  SeriesSummary,
  Shelf,
} from "@/services/audiobooks/types";
import {
  type AbsItemsSort,
  deleteLibraryItem,
  encodeFilter,
  getAuthor,
  getAuthors,
  getCollection,
  getCollections,
  getFilterData,
  getItemsInProgress,
  getLibraryItem,
  getLibraryItems,
  getPersonalizedShelves,
  getSeries,
  getSeriesBooks,
  getSeriesList,
  searchLibrary,
} from "@/services/audiobookshelf/library";
import type {
  AbsAuthor,
  AbsLibraryItem,
  AbsMediaProgress,
  AbsPage,
  AbsSeries,
  AbsSeriesRef,
} from "@/services/audiobookshelf/types";
import useAudiobookshelf, {
  isAudiobookshelfConnected,
} from "@/stores/audiobookshelf";
import {
  absAuthorName,
  absNarratorName,
  absTitle,
  snapshotFromItem,
} from "@/utils/audiobookToTrack";

export function isAudiobookshelfSource(): boolean {
  return (
    isAudiobookshelfConnected() && !!useAudiobookshelf.getState().libraryId
  );
}

function libraryId(): string {
  return useAudiobookshelf.getState().libraryId ?? "";
}

export function absProgress(
  progress: AbsMediaProgress | null | undefined,
): BookProgress | undefined {
  if (!progress || progress.episodeId) return undefined;
  return {
    progress: progress.progress,
    currentTime: progress.currentTime,
    duration: progress.duration,
    isFinished: progress.isFinished,
    updatedAt: progress.lastUpdate,
  };
}

function seriesRefs(item: AbsLibraryItem): AbsSeriesRef[] {
  const series = item.media.metadata.series;
  if (!series) return [];
  return Array.isArray(series) ? series : [series];
}

export function absBookSummary(item: AbsLibraryItem): BookSummary {
  const year = Number.parseInt(item.media.metadata.publishedYear ?? "", 10);
  return {
    id: item.id,
    source: "audiobookshelf",
    title: absTitle(item),
    author: absAuthorName(item),
    hasCover: !!item.media.coverPath,
    duration: item.media.duration,
    addedAt: item.addedAt,
    publishedYear: Number.isFinite(year) ? year : undefined,
    progress: absProgress(item.userMediaProgress),
  };
}

export function absBookDetail(item: AbsLibraryItem): BookDetail {
  const metadata = item.media.metadata;
  const series: SeriesRef[] = seriesRefs(item).map((s) => ({
    id: s.id,
    name: s.name,
    sequence: s.sequence,
  }));
  return {
    ...absBookSummary(item),
    authors: (metadata.authors ?? []).map(({ id, name }) => ({ id, name })),
    narrator: absNarratorName(item),
    series,
    genres: metadata.genres ?? [],
    publisher: metadata.publisher,
    language: metadata.language,
    description: metadata.description || metadata.descriptionPlain,
    chapters: (item.media.chapters ?? []).map(({ start, end, title }) => ({
      start,
      end,
      title,
    })),
    hasAudio: (item.media.tracks?.length ?? item.media.numAudioFiles ?? 0) > 0,
    canDelete: useAudiobookshelf.getState().canDelete,
    deleteRemovesFiles: false,
    snapshot: snapshotFromItem(item),
  };
}

function absAuthorSummary(author: AbsAuthor): AuthorSummary {
  return {
    id: author.id,
    source: "audiobookshelf",
    name: author.name,
    hasImage: !!author.imagePath,
    bookCount: author.numBooks,
  };
}

function absSeriesSummary(
  series: AbsSeries & { books?: AbsLibraryItem[]; items?: AbsLibraryItem[] },
): SeriesSummary {
  const books = series.books ?? series.items;
  return {
    id: series.id,
    name: series.name,
    description: series.description,
    coverBookId: books?.[0]?.id,
    bookCount: books?.length,
  };
}

export async function absShelves(): Promise<Shelf[]> {
  const shelves = await getPersonalizedShelves(libraryId());
  const out: Shelf[] = [];
  for (const shelf of shelves) {
    if (shelf.type === "book") {
      out.push({
        id: shelf.id,
        label: shelf.label,
        type: "book",
        entities: shelf.entities.map(absBookSummary),
      });
    } else if (shelf.type === "series") {
      out.push({
        id: shelf.id,
        label: shelf.label,
        type: "series",
        entities: shelf.entities.map(absSeriesSummary),
      });
    } else if (shelf.type === "authors") {
      out.push({
        id: shelf.id,
        label: shelf.label,
        type: "authors",
        entities: shelf.entities.map(absAuthorSummary),
      });
    }
  }
  return out;
}

export async function absBook(id: string): Promise<BookDetail> {
  return absBookDetail(await getLibraryItem(id));
}

const SORTS: Record<BookSort, AbsItemsSort> = {
  title: "media.metadata.title",
  author: "media.metadata.authorName",
  addedAt: "addedAt",
  publishedYear: "media.metadata.publishedYear",
  duration: "media.duration",
  progress: "progress",
};

const FILTER_GROUPS: Record<BookFilter["type"], string> = {
  progress: "progress",
  genre: "genres",
  narrator: "narrators",
};

export function absFilter(filter: BookFilter | undefined): string | undefined {
  return filter ? encodeFilter(FILTER_GROUPS[filter.type], filter.value) : "";
}

// The items endpoint pages by page number, so a read from an arbitrary offset
// takes the page holding it and, when it starts mid-page, the next one.
export async function absReadBooks(
  { sort, desc, filter }: BrowseQuery,
  offset: number,
  count: number,
): Promise<BookWindow> {
  const fetchPage = (page: number) =>
    getLibraryItems({
      libraryId: libraryId(),
      page,
      limit: count,
      sort: SORTS[sort],
      desc,
      filter: absFilter(filter) || undefined,
    });
  const first = Math.floor(offset / count);
  const pages: AbsPage<AbsLibraryItem>[] = [await fetchPage(first)];
  const skip = offset - first * count;
  if (skip > 0 && (first + 1) * count < pages[0].total) {
    pages.push(await fetchPage(first + 1));
  }
  const items = pages.flatMap((page) => page.results).slice(skip, skip + count);
  const next = offset + items.length;
  return {
    books: items.map(absBookSummary),
    indexes: items.map((_, i) => offset + i),
    next,
    done: items.length === 0 || next >= pages[0].total,
  };
}

export async function absAuthors(): Promise<AuthorSummary[]> {
  return (await getAuthors(libraryId())).map(absAuthorSummary);
}

export async function absAuthor(id: string): Promise<AuthorDetail> {
  const author = await getAuthor(id);
  return {
    ...absAuthorSummary(author),
    description: author.description,
    books: (author.libraryItems ?? []).map(absBookSummary),
    series: (author.series ?? []).map(absSeriesSummary),
  };
}

export async function absSeriesPage(
  page: number,
  limit: number,
): Promise<{ series: SeriesSummary[]; hasMore: boolean }> {
  const result = await getSeriesList(libraryId(), page, limit);
  return {
    series: result.results.map(absSeriesSummary),
    hasMore: (result.page + 1) * result.limit < result.total,
  };
}

function sequenceIn(item: AbsLibraryItem, seriesId: string): string | null {
  return seriesRefs(item).find((s) => s.id === seriesId)?.sequence ?? null;
}

export async function absSeries(id: string): Promise<SeriesDetail> {
  const [series, books] = await Promise.all([
    getSeries(libraryId(), id),
    getSeriesBooks(libraryId(), id),
  ]);
  return {
    ...absSeriesSummary({ ...series, books }),
    books: books.map((item) => ({
      ...absBookSummary(item),
      sequence: sequenceIn(item, id),
    })),
  };
}

export async function absCollections(): Promise<CollectionSummary[]> {
  return (await getCollections(libraryId())).map((collection) => ({
    id: collection.id,
    source: "audiobookshelf",
    name: collection.name,
    bookCount: collection.books.length,
  }));
}

export async function absCollection(id: string): Promise<CollectionDetail> {
  const collection = await getCollection(id);
  return {
    id: collection.id,
    source: "audiobookshelf",
    name: collection.name,
    description: collection.description,
    bookCount: collection.books.length,
    books: collection.books.map(absBookSummary),
  };
}

export async function absFilterData(): Promise<FilterData> {
  const data = await getFilterData(libraryId());
  return { genres: data.genres, narrators: data.narrators };
}

export async function absSearch(term: string): Promise<SearchResults> {
  const result = await searchLibrary(libraryId(), term);
  return {
    books: result.book.map(({ libraryItem }) => absBookSummary(libraryItem)),
    series: result.series.map((entry) =>
      absSeriesSummary({ ...entry.series, books: entry.books }),
    ),
    authors: result.authors.map(absAuthorSummary),
  };
}

const MORE_LIKE_THIS_LIMIT = 20;

/**
 * What a listener would look for next: the rest of the series, then the same
 * authors, then the same genre. Audiobookshelf has no recommendations.
 */
export async function absMoreLikeThis(
  book: BookDetail,
): Promise<BookSummary[]> {
  const seriesId = book.series[0]?.id;
  const authorId = book.authors[0]?.id;
  const genre = book.genres[0];
  const [series, author, byGenre] = await Promise.all([
    seriesId
      ? getSeriesBooks(libraryId(), seriesId).catch(() => [])
      : Promise.resolve([]),
    authorId
      ? getAuthor(authorId)
          .then((a) => a.libraryItems ?? [])
          .catch(() => [])
      : Promise.resolve([]),
    genre
      ? getLibraryItems({
          libraryId: libraryId(),
          page: 0,
          limit: MORE_LIKE_THIS_LIMIT,
          sort: "addedAt",
          desc: true,
          filter: encodeFilter("genres", genre),
        })
          .then((page) => page.results)
          .catch(() => [])
      : Promise.resolve([]),
  ]);
  return [...series, ...author, ...byGenre].map(absBookSummary);
}

export async function absContinueListening(): Promise<BookSummary[]> {
  const items = await getItemsInProgress();
  return items.filter((item) => item.mediaType === "book").map(absBookSummary);
}

export async function absRecentlyAdded(limit: number): Promise<BookSummary[]> {
  const page = await getLibraryItems({
    libraryId: libraryId(),
    page: 0,
    limit,
    sort: "addedAt",
    desc: true,
  });
  return page.results
    .filter((item) => item.mediaType === "book")
    .map(absBookSummary);
}

export async function absDeleteBook(id: string, deleteFiles: boolean) {
  await deleteLibraryItem(id, deleteFiles);
}
