import TestRenderer, { act } from "react-test-renderer";
import { useTrackFilter } from "@/hooks/useTrackFilter";
import type { Child } from "@/services/openSubsonic/types";

const track = (id: string, fields: Partial<Child>): Child =>
  ({ id, isDir: false, title: "", ...fields }) as Child;

const tracks = [
  track("1", { title: "Yonkers", artist: "Tyler, the Creator" }),
  track("2", {
    title: "Get Lucky",
    artist: "Various Artists",
    artists: [
      { id: "a", name: "Daft Punk" },
      { id: "b", name: "Pharrell Williams" },
    ],
    album: "Random Access Memories",
  }),
  track("3", { title: "Take On Me", artist: "a-ha", album: "Hunting High" }),
  track("4", { title: "Creator", artist: "Santigold" }),
];

type Result = ReturnType<typeof useTrackFilter>;

function Probe({
  list,
  query,
  onResult,
}: {
  list: Child[] | null;
  query: string;
  onResult: (result: Result) => void;
}) {
  onResult(useTrackFilter(list, query));
  return null;
}

function type(query: string, list: Child[] | null = tracks) {
  let result!: Result;
  const onResult = (r: Result) => {
    result = r;
  };
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(
      <Probe list={list} query="" onResult={onResult} />,
    );
  });
  act(() => {
    renderer.update(<Probe list={list} query={query} onResult={onResult} />);
  });
  return {
    now: () => ({
      ids: result.tracks?.map((t) => t.id),
      isSearching: result.isSearching,
    }),
    settle: () => {
      act(() => {
        jest.runOnlyPendingTimers();
      });
      return result.tracks?.map((t) => t.id);
    },
  };
}

const filter = (query: string, list?: Child[] | null) =>
  type(query, list).settle();

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe("useTrackFilter", () => {
  it("returns every track for a blank query", () => {
    expect(filter("  ")).toEqual(["1", "2", "3", "4"]);
  });

  it("returns nothing while the list is loading", () => {
    expect(filter("tyler", null)).toBeUndefined();
  });

  it("matches the artist", () => {
    expect(filter("tyler")).toEqual(["1"]);
  });

  it("matches every credited artist, not only the display artist", () => {
    expect(filter("pharrell")).toEqual(["2"]);
  });

  it("matches the album", () => {
    expect(filter("random access")).toEqual(["2"]);
  });

  it("matches words across fields in any order, ignoring punctuation", () => {
    expect(filter("aha take")).toEqual(["3"]);
  });

  it("keeps the list order instead of ranking", () => {
    expect(filter("creator")).toEqual(["1", "4"]);
  });

  it("falls back to fuzzy matching when nothing contains the query", () => {
    expect(filter("yonkrs")).toEqual(["1"]);
  });

  it("falls back to fuzzy matching on every credited artist and the album", () => {
    expect(filter("pharel")).toEqual(["2"]);
    expect(filter("huntign")).toEqual(["3"]);
  });

  it("does not fuzz when the query has exact matches", () => {
    expect(type("take").now()).toEqual({ ids: ["3"], isSearching: false });
  });

  it("holds the fuzzy fallback until typing pauses", () => {
    const search = type("yonkrs");
    expect(search.now()).toEqual({ ids: [], isSearching: true });
    expect(search.settle()).toEqual(["1"]);
    expect(search.now().isSearching).toBe(false);
  });

  it("returns nothing when even the fuzzy match fails", () => {
    expect(filter("zzzzzz")).toEqual([]);
  });
});
