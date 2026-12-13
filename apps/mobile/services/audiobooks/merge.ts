import type { AudiobookSource } from "@/services/audiobooks/ids";
import type {
  BookProgress,
  BookSort,
  BookSummary,
  BookWindow,
  Shelf,
} from "@/services/audiobooks/types";

// Combining what each source returns into the one list the screens show. Pure,
// so the ordering rules are testable without a server.

const collator = new Intl.Collator(undefined, {
  sensitivity: "base",
  numeric: true,
});

export const compareNames = (a: string, b: string) => collator.compare(a, b);

function sortValue(book: BookSummary, sort: BookSort): number {
  switch (sort) {
    case "addedAt":
      return book.addedAt ?? 0;
    case "publishedYear":
      return book.publishedYear ?? 0;
    case "duration":
      return book.duration ?? 0;
    case "progress":
      return book.progress?.updatedAt ?? 0;
    default:
      return 0;
  }
}

export function compareBooks(
  sort: BookSort,
  desc: boolean,
): (a: BookSummary, b: BookSummary) => number {
  const direction = desc ? -1 : 1;
  return (a, b) => {
    let result = 0;
    if (sort === "title") result = compareNames(a.title, b.title);
    else if (sort === "author")
      result =
        compareNames(a.author, b.author) || compareNames(a.title, b.title);
    else result = sortValue(a, sort) - sortValue(b, sort);
    return result * direction;
  };
}

/** Where each source's listing was read up to; absent once it is exhausted. */
export type BrowseCursor = Partial<Record<AudiobookSource, number>>;

/**
 * Up to `count` books from the sources' windows, in order. Each window is
 * already sorted by its server, so this only ever takes from the front of one
 * (a k-way merge): a server collating slightly differently from `compare` can
 * put two books in a surprising order, but never skip one.
 */
export function mergeWindows(
  windows: Partial<Record<AudiobookSource, BookWindow>>,
  cursor: BrowseCursor,
  compare: (a: BookSummary, b: BookSummary) => number,
  count: number,
): { books: BookSummary[]; cursor: BrowseCursor; done: boolean } {
  const sources = Object.keys(windows) as AudiobookSource[];
  const taken: Partial<Record<AudiobookSource, number>> = {};
  const books: BookSummary[] = [];
  while (books.length < count) {
    let best: AudiobookSource | null = null;
    for (const source of sources) {
      const window = windows[source] as BookWindow;
      const head = window.books[taken[source] ?? 0];
      if (!head) continue;
      if (
        best === null ||
        compare(head, (windows[best] as BookWindow).books[taken[best] ?? 0]) < 0
      ) {
        best = source;
      }
    }
    if (best === null) break;
    const index = taken[best] ?? 0;
    books.push((windows[best] as BookWindow).books[index]);
    taken[best] = index + 1;
  }
  const next: BrowseCursor = {};
  for (const source of sources) {
    const window = windows[source] as BookWindow;
    const used = taken[source] ?? 0;
    const exhausted = window.done && used === window.books.length;
    if (exhausted) continue;
    if (used > 0) next[source] = window.indexes[used - 1] + 1;
    else if (window.books.length === 0) next[source] = window.next;
    else next[source] = cursor[source] ?? 0;
  }
  return { books, cursor: next, done: Object.keys(next).length === 0 };
}

const SHELF_ORDER = [
  "continue-listening",
  "continue-series",
  "recently-added",
  "recent-series",
  "discover",
  "listen-again",
  "recommended",
  "newest-authors",
];

function shelfRank(id: string): number {
  const rank = SHELF_ORDER.indexOf(id);
  return rank < 0 ? SHELF_ORDER.length : rank;
}

// The moment that puts a book on a shelf, newest first.
function shelfTime(
  shelfId: string,
  book: BookSummary,
  progressOf: (book: BookSummary) => BookProgress | undefined,
): number {
  if (shelfId === "recently-added") return book.addedAt ?? 0;
  return progressOf(book)?.updatedAt ?? book.addedAt ?? 0;
}

/**
 * One list of shelves from every source's: shelves with the same id become one,
 * their books interleaved by recency, their authors and series in turn.
 */
export function mergeShelves(
  lists: Shelf[][],
  progressOf: (book: BookSummary) => BookProgress | undefined,
): Shelf[] {
  const byId = new Map<string, Shelf>();
  for (const shelves of lists) {
    for (const shelf of shelves) {
      const existing = byId.get(shelf.id);
      if (!existing) {
        byId.set(shelf.id, shelf);
      } else if (existing.type === "book" && shelf.type === "book") {
        byId.set(shelf.id, {
          ...existing,
          entities: [...existing.entities, ...shelf.entities].sort(
            (a, b) =>
              shelfTime(shelf.id, b, progressOf) -
              shelfTime(shelf.id, a, progressOf),
          ),
        });
      } else if (existing.type === shelf.type) {
        byId.set(shelf.id, {
          ...existing,
          entities: [...existing.entities, ...shelf.entities],
        } as Shelf);
      }
    }
  }
  return [...byId.values()]
    .filter((shelf) => shelf.entities.length > 0)
    .sort((a, b) => shelfRank(a.id) - shelfRank(b.id));
}

/** Results from every source that answered; the first error when none did. */
export async function settleSources<T>(tasks: Promise<T>[]): Promise<T[]> {
  const results = await Promise.allSettled(tasks);
  const values = results
    .filter(
      (r): r is PromiseFulfilledResult<Awaited<T>> => r.status === "fulfilled",
    )
    .map((r) => r.value);
  if (values.length === 0 && results.length > 0) {
    throw (results[0] as PromiseRejectedResult).reason;
  }
  return values;
}

export function uniqueSorted(values: string[]): string[] {
  return [...new Set(values.filter((value) => !!value))].sort(compareNames);
}
