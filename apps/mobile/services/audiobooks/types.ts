import type { AudiobookSource } from "@/services/audiobooks/ids";
import type { AudiobookSnapshot } from "@/stores/audiobookProgress";
import type { AudiobookChapterSpan } from "@/utils/audiobookTimeline";

// What the audiobook screens show, whichever server a book comes from. Every id
// is a source-qualified id from services/audiobooks/ids.ts.

export interface BookProgress {
  progress: number;
  currentTime: number;
  duration: number;
  isFinished: boolean;
  // Epoch ms of the last change, so the newer of two readings wins.
  updatedAt: number;
}

export interface BookSummary {
  id: string;
  source: AudiobookSource;
  title: string;
  author: string;
  hasCover: boolean;
  duration?: number;
  addedAt?: number;
  publishedYear?: number;
  // The server's reading, when the listing carries one (Jellyfin's user data).
  progress?: BookProgress;
}

export interface NamedRef {
  id: string;
  name: string;
}

export interface SeriesRef extends NamedRef {
  sequence?: string | null;
}

export interface BookDetail extends BookSummary {
  authors: NamedRef[];
  narrator: string;
  series: SeriesRef[];
  genres: string[];
  publisher?: string | null;
  language?: string | null;
  description?: string | null;
  chapters: AudiobookChapterSpan[];
  hasAudio: boolean;
  canDelete: boolean;
  // Jellyfin deletes a book's files with it; Audiobookshelf can do either.
  deleteRemovesFiles: boolean;
  // Server-side favorite, for sources that have favorites of their own.
  isFavorite?: boolean;
  snapshot: AudiobookSnapshot | null;
}

export interface AuthorSummary {
  id: string;
  source: AudiobookSource;
  name: string;
  hasImage: boolean;
  bookCount?: number;
}

export interface SeriesSummary {
  id: string;
  name: string;
  description?: string | null;
  coverBookId?: string;
  bookCount?: number;
}

export interface AuthorDetail extends AuthorSummary {
  description?: string | null;
  books: BookSummary[];
  series: SeriesSummary[];
}

export interface SeriesDetail extends SeriesSummary {
  books: (BookSummary & { sequence?: string | null })[];
}

export interface CollectionSummary {
  id: string;
  source: AudiobookSource;
  name: string;
  bookCount: number;
}

export interface CollectionDetail extends CollectionSummary {
  description?: string | null;
  books: BookSummary[];
}

export type Shelf =
  | { id: string; label: string; type: "book"; entities: BookSummary[] }
  | { id: string; label: string; type: "series"; entities: SeriesSummary[] }
  | { id: string; label: string; type: "authors"; entities: AuthorSummary[] };

export type BookSort =
  | "title"
  | "author"
  | "addedAt"
  | "publishedYear"
  | "duration"
  | "progress";

export type ProgressFilter = "not-started" | "in-progress" | "finished";

export type BookFilter =
  | { type: "progress"; value: ProgressFilter }
  | { type: "genre"; value: string }
  | { type: "narrator"; value: string };

export interface BrowseQuery {
  sort: BookSort;
  desc: boolean;
  filter?: BookFilter;
}

export interface FilterData {
  genres: string[];
  narrators: string[];
}

export interface SearchResults {
  books: BookSummary[];
  series: SeriesSummary[];
  authors: AuthorSummary[];
}

/** A run of books read from one source, at `offset` in its sorted listing. */
export interface BookWindow {
  books: BookSummary[];
  // Each book's index in the source's own (unfiltered) listing.
  indexes: number[];
  // Where the source's next read starts, and whether there is more after it.
  next: number;
  done: boolean;
}
