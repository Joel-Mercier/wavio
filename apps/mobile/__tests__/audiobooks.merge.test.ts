import {
  compareBooks,
  mergeShelves,
  mergeWindows,
} from "@/services/audiobooks/merge";
import type { BookSummary, BookWindow } from "@/services/audiobooks/types";

const book = (
  id: string,
  title: string,
  extra: Partial<BookSummary> = {},
): BookSummary => ({
  id,
  source: id.startsWith("jf:") ? "jellyfin" : "audiobookshelf",
  title,
  author: "",
  hasCover: false,
  ...extra,
});

const window = (
  books: BookSummary[],
  start: number,
  done: boolean,
): BookWindow => ({
  books,
  indexes: books.map((_, i) => start + i),
  next: start + books.length,
  done,
});

describe("mergeWindows", () => {
  const byTitle = compareBooks("title", false);

  it("interleaves the sources in order and resumes each where it stopped", () => {
    const first = mergeWindows(
      {
        audiobookshelf: window(
          [book("a1", "Alpha"), book("a2", "Delta")],
          0,
          false,
        ),
        jellyfin: window(
          [book("jf:1", "Bravo"), book("jf:2", "Charlie")],
          0,
          true,
        ),
      },
      { audiobookshelf: 0, jellyfin: 0 },
      byTitle,
      3,
    );
    expect(first.books.map((b) => b.title)).toEqual([
      "Alpha",
      "Bravo",
      "Charlie",
    ]);
    expect(first.cursor).toEqual({ audiobookshelf: 1 });
    expect(first.done).toBe(false);
  });

  it("keeps a source whose window gave nothing at the offset it reached", () => {
    const result = mergeWindows(
      {
        audiobookshelf: window([book("a1", "Alpha")], 4, true),
        jellyfin: { books: [], indexes: [], next: 30, done: false },
      },
      { audiobookshelf: 4, jellyfin: 10 },
      byTitle,
      10,
    );
    expect(result.cursor).toEqual({ jellyfin: 30 });
    expect(result.done).toBe(false);
  });

  it("follows the source's own indexes, so filtered-out books aren't read twice", () => {
    const result = mergeWindows(
      {
        jellyfin: {
          books: [book("jf:1", "A"), book("jf:2", "B")],
          indexes: [3, 9],
          next: 12,
          done: false,
        },
      },
      { jellyfin: 0 },
      byTitle,
      1,
    );
    expect(result.cursor).toEqual({ jellyfin: 4 });
  });

  it("is done once every source is exhausted", () => {
    const result = mergeWindows(
      { audiobookshelf: window([book("a1", "Alpha")], 0, true) },
      { audiobookshelf: 0 },
      byTitle,
      10,
    );
    expect(result).toMatchObject({ cursor: {}, done: true });
  });
});

describe("mergeShelves", () => {
  it("combines same shelves by recency and orders them", () => {
    const shelves = mergeShelves(
      [
        [
          {
            id: "recently-added",
            label: "",
            type: "book",
            entities: [book("a1", "Old", { addedAt: 1 })],
          },
          {
            id: "continue-listening",
            label: "",
            type: "book",
            entities: [book("a2", "Abs", { addedAt: 5 })],
          },
        ],
        [
          {
            id: "continue-listening",
            label: "",
            type: "book",
            entities: [
              book("jf:1", "Jf", {
                progress: {
                  progress: 0.5,
                  currentTime: 1,
                  duration: 2,
                  isFinished: false,
                  updatedAt: 10,
                },
              }),
            ],
          },
          {
            id: "recently-added",
            label: "",
            type: "book",
            entities: [book("jf:2", "New", { addedAt: 9 })],
          },
          { id: "listen-again", label: "", type: "book", entities: [] },
        ],
      ],
      (b) => b.progress,
    );
    expect(shelves.map((s) => s.id)).toEqual([
      "continue-listening",
      "recently-added",
    ]);
    expect(shelves[0].entities.map((e) => e.id)).toEqual(["jf:1", "a2"]);
    expect(shelves[1].entities.map((e) => e.id)).toEqual(["jf:2", "a1"]);
  });
});
