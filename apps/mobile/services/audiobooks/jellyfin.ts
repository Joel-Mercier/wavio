import {
  jellyfinAudiobookId,
  nativeAudiobookId,
} from "@/services/audiobooks/ids";
import type {
  AuthorDetail,
  AuthorSummary,
  BookDetail,
  BookProgress,
  BookSort,
  BookSummary,
  BookWindow,
  BrowseQuery,
  CollectionDetail,
  CollectionSummary,
  FilterData,
  SearchResults,
  Shelf,
} from "@/services/audiobooks/types";
import {
  type AudiobookItemsParams,
  deleteAudiobookItem,
  getAudiobookAuthors,
  getAudiobookCollections,
  getAudiobookGenres,
  getAudiobookItem,
  getAudiobookItems,
  getAudiobookLibraries,
  getAudiobookNarrators,
  getJellyfinItem,
  getResumingAudiobooks,
  type JellyfinBookLibrary,
  setJellyfinFavorite,
  TICKS_PER_SECOND,
} from "@/services/jellyfin/audiobooks";
import type { BaseItemDto } from "@/services/jellyfin/types";
import type { AudiobookSnapshot } from "@/stores/audiobookProgress";
import { currentAuthScope, useAuthBase } from "@/stores/auth";
import { useJellyfinAudiobooksBase } from "@/stores/jellyfinAudiobooks";
import type { AudiobookChapterSpan } from "@/utils/audiobookTimeline";

export function isJellyfinAudiobookSource(): boolean {
  return (
    useAuthBase.getState().serverType === "jellyfin" &&
    useJellyfinAudiobooksBase.getState().libraries.length > 0
  );
}

const refreshing = new Map<string, Promise<JellyfinBookLibrary[]>>();

/** Re-read which of the server's libraries hold audiobooks. */
export function refreshJellyfinAudiobookLibraries(): Promise<
  JellyfinBookLibrary[]
> {
  if (useAuthBase.getState().serverType !== "jellyfin") {
    if (useJellyfinAudiobooksBase.getState().libraries.length > 0) {
      useJellyfinAudiobooksBase.getState().setLibraries([]);
    }
    return Promise.resolve([]);
  }
  const scope = currentAuthScope();
  const inFlight = refreshing.get(scope);
  if (inFlight) return inFlight;
  const request = getAudiobookLibraries()
    .then((libraries) => {
      if (currentAuthScope() === scope) {
        useJellyfinAudiobooksBase.getState().setLibraries(libraries);
      }
      return libraries;
    })
    .finally(() => {
      refreshing.delete(scope);
    });
  refreshing.set(scope, request);
  return request;
}

function libraryIds(): string[] {
  return useJellyfinAudiobooksBase.getState().libraries.map((l) => l.id);
}

const seconds = (ticks: number | undefined) =>
  ticks && Number.isFinite(ticks) ? ticks / TICKS_PER_SECOND : 0;

const time = (date: string | undefined) => {
  const ms = date ? Date.parse(date) : Number.NaN;
  return Number.isFinite(ms) ? ms : undefined;
};

export function jellyfinProgress(item: BaseItemDto): BookProgress | undefined {
  const data = item.UserData;
  if (!data) return undefined;
  const duration = seconds(item.RunTimeTicks);
  const currentTime = seconds(data.PlaybackPositionTicks);
  if (!data.Played && currentTime <= 0) return undefined;
  return {
    progress: data.Played ? 1 : duration > 0 ? currentTime / duration : 0,
    currentTime: data.Played ? duration : currentTime,
    duration,
    isFinished: !!data.Played,
    updatedAt: time(data.LastPlayedDate) ?? 0,
  };
}

function peopleOf(item: BaseItemDto, type: string): string[] {
  return (item.People ?? [])
    .filter((person) => person.Type === type && !!person.Name)
    .map((person) => person.Name as string);
}

function authorOf(item: BaseItemDto): string {
  return (
    item.AlbumArtist ||
    peopleOf(item, "Author").join(", ") ||
    (item.Artists ?? []).join(", ")
  );
}

export function jellyfinBookSummary(item: BaseItemDto): BookSummary {
  return {
    id: jellyfinAudiobookId(item.Id),
    source: "jellyfin",
    title: item.Name ?? "",
    author: authorOf(item),
    hasCover: !!item.ImageTags?.Primary,
    duration: seconds(item.RunTimeTicks) || undefined,
    addedAt: time(item.DateCreated),
    publishedYear: item.ProductionYear,
    progress: jellyfinProgress(item),
  };
}

// Chapters past the end are leftovers of a re-encode; each runs to the next.
export function jellyfinChapters(
  item: BaseItemDto,
  duration: number,
): AudiobookChapterSpan[] {
  const starts = (item.Chapters ?? [])
    .map((chapter, index) => ({
      start: seconds(chapter.StartPositionTicks),
      title: chapter.Name || `${index + 1}`,
    }))
    .filter((chapter) => duration <= 0 || chapter.start < duration)
    .sort((a, b) => a.start - b.start);
  return starts.map((chapter, index) => ({
    ...chapter,
    end: starts[index + 1]?.start ?? duration,
  }));
}

const MIME_TYPES: Record<string, string> = {
  m4b: "audio/mp4",
  m4a: "audio/mp4",
  mov: "audio/mp4",
  mp4: "audio/mp4",
  aac: "audio/aac",
  mp3: "audio/mpeg",
  flac: "audio/flac",
  ogg: "audio/ogg",
  opus: "audio/ogg",
  oga: "audio/ogg",
  wav: "audio/wav",
};

// Listings give the demuxer's list ("mov,mp4,m4a,…"); the file's own
// extension says what it is.
function containerOf(item: BaseItemDto): string {
  const source = item.MediaSources?.[0];
  const container = (source?.Container ?? item.Container ?? "")
    .trim()
    .toLowerCase();
  if (container && !container.includes(",")) return container;
  const ext = (source?.Path ?? item.Path ?? "").split(".").pop()?.toLowerCase();
  if (ext && ext.length <= 4 && !ext.includes("/")) return ext;
  return container.split(",")[0] || "mp3";
}

// One file per book: Jellyfin makes a separate item of every file.
export function jellyfinSnapshot(
  item: BaseItemDto,
  libraryId = "",
): AudiobookSnapshot | null {
  const duration = seconds(item.RunTimeTicks);
  if (duration <= 0) return null;
  const ext = containerOf(item);
  const summary = jellyfinBookSummary(item);
  const narrator = peopleOf(item, "Narrator").join(", ");
  return {
    itemId: summary.id,
    libraryId,
    title: summary.title,
    author: summary.author,
    narrator: narrator || undefined,
    hasCover: summary.hasCover,
    duration,
    chapters: jellyfinChapters(item, duration),
    files: [
      {
        index: 1,
        ino: item.Id,
        startOffset: 0,
        duration,
        mimeType: MIME_TYPES[ext] ?? "audio/mpeg",
        ext,
        size: item.MediaSources?.[0]?.Size ?? 0,
      },
    ],
    savedAt: Date.now(),
  };
}

export function jellyfinBookDetail(item: BaseItemDto): BookDetail {
  const summary = jellyfinBookSummary(item);
  const snapshot = jellyfinSnapshot(item);
  return {
    ...summary,
    authors: (item.AlbumArtists ?? []).map((artist) => ({
      id: jellyfinAudiobookId(artist.Id),
      name: artist.Name,
    })),
    narrator: peopleOf(item, "Narrator").join(", "),
    series: [],
    genres: item.Genres ?? [],
    publisher: item.Studios?.[0]?.Name ?? null,
    language: null,
    description: item.Overview ?? null,
    chapters: snapshot?.chapters ?? [],
    hasAudio: !!snapshot,
    canDelete: item.CanDelete === true,
    deleteRemovesFiles: true,
    isFavorite: !!item.UserData?.IsFavorite,
    snapshot,
  };
}

export function jellyfinAuthorSummary(artist: BaseItemDto): AuthorSummary {
  return {
    id: jellyfinAudiobookId(artist.Id),
    source: "jellyfin",
    name: artist.Name ?? "",
    hasImage: !!artist.ImageTags?.Primary,
  };
}

const SHELF_SIZE = 12;

const books = (rsp: { Items: BaseItemDto[] }) =>
  rsp.Items.map(jellyfinBookSummary);

export async function jellyfinShelves(): Promise<Shelf[]> {
  const [resuming, recent, again, authors] = await Promise.all([
    getResumingAudiobooks(SHELF_SIZE),
    getAudiobookItems({
      SortBy: "DateCreated,SortName",
      SortOrder: "Descending",
      Limit: SHELF_SIZE,
    }),
    getAudiobookItems({
      IsPlayed: true,
      SortBy: "DatePlayed",
      SortOrder: "Descending",
      Limit: SHELF_SIZE,
    }),
    getAudiobookAuthors(libraryIds(), {
      SortBy: "DateCreated",
      SortOrder: "Descending",
      Limit: SHELF_SIZE,
    }),
  ]);
  return [
    {
      id: "continue-listening",
      label: "Continue listening",
      type: "book",
      entities: resuming.map(jellyfinBookSummary),
    },
    {
      id: "recently-added",
      label: "Recently added",
      type: "book",
      entities: books(recent),
    },
    {
      id: "listen-again",
      label: "Listen again",
      type: "book",
      entities: books(again),
    },
    {
      id: "newest-authors",
      label: "Newest authors",
      type: "authors",
      entities: authors.map(jellyfinAuthorSummary),
    },
  ];
}

export async function jellyfinBook(id: string): Promise<BookDetail> {
  return jellyfinBookDetail(await getAudiobookItem(nativeAudiobookId(id)));
}

const SORTS: Record<BookSort, string> = {
  title: "SortName",
  author: "AlbumArtist,SortName",
  addedAt: "DateCreated,SortName",
  publishedYear: "ProductionYear,PremiereDate,SortName",
  duration: "Runtime,SortName",
  progress: "DatePlayed,SortName",
};

function filterParams(filter: BrowseQuery["filter"]): AudiobookItemsParams {
  if (!filter) return {};
  switch (filter.type) {
    case "genre":
      return { Genres: filter.value };
    case "narrator":
      return { Person: filter.value, PersonTypes: "Narrator" };
    case "progress":
      if (filter.value === "finished") return { IsPlayed: true };
      if (filter.value === "in-progress") return { Filters: "IsResumable" };
      return { IsPlayed: false };
  }
}

// "Not started" has no server filter: unplayed still includes books in
// progress, which are dropped here. That can empty a whole read, so reading
// carries on until something is left or the listing ends.
const MAX_FILTERED_READS = 5;

export async function jellyfinReadBooks(
  query: BrowseQuery,
  offset: number,
  count: number,
): Promise<BookWindow> {
  const notStarted =
    query.filter?.type === "progress" && query.filter.value === "not-started";
  let start = offset;
  for (let read = 0; ; read += 1) {
    const rsp = await getAudiobookItems({
      SortBy: SORTS[query.sort],
      SortOrder: query.desc ? "Descending" : "Ascending",
      StartIndex: start,
      Limit: count,
      ...filterParams(query.filter),
    });
    const items = rsp.Items ?? [];
    const next = start + items.length;
    const done =
      items.length === 0 ||
      (rsp.TotalRecordCount != null && next >= rsp.TotalRecordCount);
    const kept = items
      .map((item, i) => ({ item, index: start + i }))
      .filter(
        ({ item }) =>
          !notStarted || !((item.UserData?.PlaybackPositionTicks ?? 0) > 0),
      );
    if (kept.length > 0 || done || read + 1 >= MAX_FILTERED_READS) {
      return {
        books: kept.map(({ item }) => jellyfinBookSummary(item)),
        indexes: kept.map(({ index }) => index),
        next,
        done,
      };
    }
    start = next;
  }
}

export async function jellyfinAuthors(): Promise<AuthorSummary[]> {
  const authors = await getAudiobookAuthors(libraryIds(), {
    SortBy: "SortName",
  });
  return authors.map(jellyfinAuthorSummary);
}

export async function jellyfinAuthor(id: string): Promise<AuthorDetail> {
  const nativeId = nativeAudiobookId(id);
  const [artist, items] = await Promise.all([
    getJellyfinItem(nativeId),
    getAudiobookItems({
      AlbumArtistIds: nativeId,
      SortBy: "ProductionYear,SortName",
    }),
  ]);
  return {
    ...jellyfinAuthorSummary(artist),
    bookCount: items.TotalRecordCount ?? items.Items.length,
    description: artist.Overview ?? null,
    books: books(items),
    series: [],
  };
}

export async function jellyfinCollections(): Promise<CollectionSummary[]> {
  return (await getAudiobookCollections()).map(({ item, bookCount }) => ({
    id: jellyfinAudiobookId(item.Id),
    source: "jellyfin",
    name: item.Name ?? "",
    bookCount,
  }));
}

export async function jellyfinCollection(
  id: string,
): Promise<CollectionDetail> {
  const nativeId = nativeAudiobookId(id);
  const [set, items] = await Promise.all([
    getJellyfinItem(nativeId),
    getAudiobookItems({ ParentId: nativeId, SortBy: "SortName" }),
  ]);
  const list = books(items);
  return {
    id,
    source: "jellyfin",
    name: set.Name ?? "",
    description: set.Overview ?? null,
    bookCount: list.length,
    books: list,
  };
}

export async function jellyfinFilterData(): Promise<FilterData> {
  const [genres, narrators] = await Promise.all([
    getAudiobookGenres(),
    // Before 12.0 there are no Narrator people, and the list just comes back
    // empty; a server that refuses it costs only the narrator filters.
    getAudiobookNarrators().catch(() => []),
  ]);
  return { genres, narrators };
}

const SEARCH_LIMIT = 25;

export async function jellyfinSearch(term: string): Promise<SearchResults> {
  const [items, authors] = await Promise.all([
    getAudiobookItems({
      SearchTerm: term,
      SortBy: "SortName",
      Limit: SEARCH_LIMIT,
    }),
    getAudiobookAuthors(libraryIds(), {
      SearchTerm: term,
      SortBy: "SortName",
      Limit: SEARCH_LIMIT,
    }),
  ]);
  return {
    books: books(items),
    series: [],
    authors: authors.map(jellyfinAuthorSummary),
  };
}

const MORE_LIKE_THIS_LIMIT = 20;

/** The same author's other books, then the same genre's. */
export async function jellyfinMoreLikeThis(
  book: BookDetail,
): Promise<BookSummary[]> {
  const authorId = book.authors[0]?.id;
  const genre = book.genres[0];
  const exclude = nativeAudiobookId(book.id);
  const [byAuthor, byGenre] = await Promise.all([
    authorId
      ? getAudiobookItems({
          AlbumArtistIds: nativeAudiobookId(authorId),
          ExcludeItemIds: exclude,
          SortBy: "ProductionYear,SortName",
          Limit: MORE_LIKE_THIS_LIMIT,
        }).catch(() => ({ Items: [] }))
      : Promise.resolve({ Items: [] }),
    genre
      ? getAudiobookItems({
          Genres: genre,
          ExcludeItemIds: exclude,
          SortBy: "DateCreated",
          SortOrder: "Descending",
          Limit: MORE_LIKE_THIS_LIMIT,
        }).catch(() => ({ Items: [] }))
      : Promise.resolve({ Items: [] }),
  ]);
  return [...books(byAuthor), ...books(byGenre)];
}

export async function jellyfinContinueListening(
  limit: number,
): Promise<BookSummary[]> {
  return (await getResumingAudiobooks(limit)).map(jellyfinBookSummary);
}

export async function jellyfinRecentlyAdded(
  limit: number,
): Promise<BookSummary[]> {
  return books(
    await getAudiobookItems({
      SortBy: "DateCreated,SortName",
      SortOrder: "Descending",
      Limit: limit,
    }),
  );
}

export async function jellyfinFavorites(): Promise<{
  books: BookSummary[];
  authors: AuthorSummary[];
}> {
  const [items, authors] = await Promise.all([
    getAudiobookItems({ IsFavorite: true, SortBy: "SortName" }),
    getAudiobookAuthors(libraryIds(), { IsFavorite: true, SortBy: "SortName" }),
  ]);
  return {
    books: books(items),
    authors: authors.map(jellyfinAuthorSummary),
  };
}

export async function jellyfinSetFavorite(id: string, favorite: boolean) {
  await setJellyfinFavorite(nativeAudiobookId(id), favorite);
}

export async function jellyfinDeleteBook(id: string) {
  await deleteAudiobookItem(nativeAudiobookId(id));
}
