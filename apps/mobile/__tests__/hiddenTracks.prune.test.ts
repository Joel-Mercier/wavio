jest.mock("@/config/storage", () => {
  const mem = new Map<string, string>();
  const make = () => ({
    setItem: (k: string, v: string) => mem.set(k, v),
    getItem: (k: string) => mem.get(k) ?? null,
    removeItem: (k: string) => mem.delete(k),
  });
  return {
    storage: {
      set: (k: string, v: string) => mem.set(k, v),
      getString: (k: string) => mem.get(k) ?? null,
      remove: (k: string) => mem.delete(k),
    },
    zustandStorage: make(),
    createScopedStorage: () => make(),
    createDynamicScopedStorage: () => make(),
    getAuthScope: () => "scope",
  };
});

jest.mock("@/stores/auth", () => ({
  useAuthBase: { getState: () => ({ url: "u", username: "n" }) },
}));

jest.mock("@/services/player", () => ({
  pause: jest.fn(),
  moveToIndex: (index: number) =>
    jest
      .requireActual("@/stores/queue")
      .default.getState()
      .setCurrentIndex(index),
}));

import {
  allowArtist,
  blockArtist,
  hideTrack,
  recommendAlbum,
  recommendArtist,
  recommendGenre,
  recommendTrack,
  restoreToQueue,
  unhideTrack,
  unrecommendAlbum,
  unrecommendArtist,
  unrecommendGenre,
  unrecommendTrack,
} from "@/services/hiddenTracks";
import { pause } from "@/services/player";
import useHiddenTracks from "@/stores/hiddenTracks";
import useQueue from "@/stores/queue";

const track = (id: string, artistId = "other") => ({
  id,
  url: `u://${id}`,
  artistId,
});

const get = () => useQueue.getState();
const ids = () => get().queue.map((t) => t.id);
const current = () => get().getCurrent()?.id;

beforeEach(() => {
  jest.clearAllMocks();
  useHiddenTracks.getState().clearAll();
  useQueue.setState({
    queue: [],
    currentIndex: null,
    removePlayed: false,
    repeatMode: "off",
    shuffle: false,
    originalOrderIds: null,
    source: null,
  });
});

describe("hiding what is in the queue", () => {
  test("moves off the hidden current track on repeat-one", () => {
    get().setQueue([track("a"), track("b"), track("c")], 0);
    get().setRepeatMode("one");
    hideTrack(track("a"));
    expect(current()).toBe("b");
    expect(ids()).toEqual(["b", "c"]);
    expect(pause).not.toHaveBeenCalled();
  });

  test("wraps past a blocked artist on repeat-all and drops its played copies", () => {
    get().setQueue([track("a1", "A"), track("b"), track("a2", "A")], 2);
    get().setRepeatMode("all");
    blockArtist({ id: "A" });
    expect(ids()).toEqual(["b"]);
    expect(current()).toBe("b");
  });

  test("pauses on the current track when nothing visible follows it", () => {
    get().setQueue([track("b"), track("a1", "A"), track("a2", "A")], 1);
    blockArtist({ id: "A" });
    expect(pause).toHaveBeenCalled();
    expect(ids()).toEqual(["b", "a1"]);
    expect(current()).toBe("a1");
  });

  test("undo puts played and upcoming copies back where they were", () => {
    get().setQueue(
      [track("a1", "A"), track("b"), track("a2", "A"), track("c")],
      2,
    );
    const removed = blockArtist({ id: "A" });
    expect(ids()).toEqual(["b", "c"]);
    expect(current()).toBe("c");
    allowArtist("A");
    restoreToQueue(removed);
    expect(ids()).toEqual(["a1", "b", "a2", "c"]);
    expect(current()).toBe("c");
  });

  test("undoing a hide of an allowed track keeps it playable", () => {
    get().setQueue([track("x"), track("y", "A"), track("z")], 0);
    blockArtist({ id: "A" });
    useHiddenTracks.getState().allowTrack("y", ["A"]);
    get().addToQueue(track("y", "A"));
    const removed = hideTrack(track("y", "A"));
    unhideTrack("y");
    restoreToQueue(removed);
    expect(ids()).toContain("y");
    expect(useHiddenTracks.getState().allowed.y?.artistKeys).toEqual(["A"]);
  });
});

describe("not recommending what is in the queue", () => {
  const auto = (id: string, artistId = "other") => ({
    ...track(id, artistId),
    autoQueued: true,
  });

  test("only drops what radio queued ahead, keeping the current and picked tracks", () => {
    get().setQueue(
      [auto("a1", "A"), auto("a2", "A"), track("a3", "A"), auto("b")],
      1,
    );
    get().addToQueue({ ...auto("a4", "A") });
    const removed = unrecommendArtist({ id: "A" });
    expect(current()).toBe("a2");
    expect(ids()).toEqual(["a1", "a2", "a4", "a3", "b"]);
    expect(removed).toEqual([]);
    expect(pause).not.toHaveBeenCalled();
  });

  test("undo puts the upcoming auto-queued copies back", () => {
    get().setQueue([track("x"), auto("y"), auto("z"), auto("y2", "A")], 0);
    const removed = unrecommendTrack(auto("y"));
    expect(ids()).toEqual(["x", "z", "y2"]);
    recommendTrack("y");
    restoreToQueue(removed);
    expect(ids()).toEqual(["x", "y", "z", "y2"]);

    const byArtist = unrecommendArtist({ id: "A" });
    expect(ids()).toEqual(["x", "y", "z"]);
    recommendArtist("A");
    restoreToQueue(byArtist);
    expect(ids()).toEqual(["x", "y", "z", "y2"]);
    expect(useHiddenTracks.getState().unrecommendedArtists).toEqual({});
  });

  test("drops played radio copies only when repeat-all would wrap to them", () => {
    get().setQueue([auto("p", "A"), track("cur"), auto("n", "A")], 1);
    unrecommendArtist({ id: "A" });
    expect(ids()).toEqual(["p", "cur"]);
    recommendArtist("A");

    get().setQueue([auto("p", "A"), track("cur"), auto("n", "A")], 1);
    get().setRepeatMode("all");
    const removed = unrecommendArtist({ id: "A" });
    expect(ids()).toEqual(["cur"]);
    expect(current()).toBe("cur");
    recommendArtist("A");
    restoreToQueue(removed);
    expect(ids()).toEqual(["p", "cur", "n"]);
    expect(current()).toBe("cur");
  });

  test("drops upcoming radio copies from a marked album or genre, with undo", () => {
    get().setQueue(
      [
        track("cur"),
        { ...auto("al"), albumId: "album-1" },
        { ...auto("xmas"), genre: "Pop", genres: [{ name: "Christmas" }] },
        { ...auto("keep"), albumId: "album-2", genre: "Rock" },
      ],
      0,
    );
    const byAlbum = unrecommendAlbum({ id: "album-1", name: "Album" });
    const byGenre = unrecommendGenre(" christmas ");
    expect(ids()).toEqual(["cur", "keep"]);
    expect(useHiddenTracks.getState().unrecommendedGenres).toEqual({
      christmas: expect.objectContaining({ name: "christmas" }),
    });

    recommendGenre("Christmas");
    restoreToQueue(byGenre);
    recommendAlbum("album-1");
    restoreToQueue(byAlbum);
    expect(ids()).toEqual(["cur", "al", "xmas", "keep"]);
    expect(useHiddenTracks.getState().unrecommendedAlbums).toEqual({});
    expect(useHiddenTracks.getState().unrecommendedGenres).toEqual({});
  });

  test("keeps the marks apart from hides", () => {
    unrecommendTrack(track("t"));
    expect(useHiddenTracks.getState().tracks).toEqual({});
    expect(Object.keys(useHiddenTracks.getState().unrecommendedTracks)).toEqual(
      ["t"],
    );
  });
});
