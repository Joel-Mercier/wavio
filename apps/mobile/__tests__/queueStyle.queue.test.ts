// Mock MMKV-backed storage with an in-memory implementation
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

import useQueue, {
  claimMixedIn,
  MAX_QUEUE_TRACKS,
  peekNextTrack,
  peekNextTracks,
  type QueueTrack,
  replaceableAutoTail,
} from "@/stores/queue";

const track = (id: string, extra: Partial<QueueTrack> = {}): QueueTrack => ({
  id,
  url: `url://${id}`,
  ...extra,
});
const tracks = (...list: string[]) => list.map((id) => track(id));
const get = () => useQueue.getState();
const ids = () => get().queue.map((t) => t.id);

beforeEach(() => {
  useQueue.setState({
    queue: [],
    currentIndex: null,
    removePlayed: false,
    repeatMode: "off",
    shuffle: false,
    originalOrderIds: null,
    source: null,
    shuffledSources: {},
  });
});

describe("insertMixedIn", () => {
  test("goes between the two songs it was picked for, marked as the app's", () => {
    get().setQueue(tracks("a", "b", "c"), 0);
    expect(get().insertMixedIn("a", "b", tracks("m1", "m2"))).toBe(2);
    expect(ids()).toEqual(["a", "m1", "m2", "b", "c"]);
    expect(get().queue[1]).toMatchObject({ autoQueued: true, mixedIn: true });
    expect(get().currentIndex).toBe(0);
  });

  test.each([
    ["the track moved on", () => get().setCurrentIndex(1)],
    ["something was queued to play next", () => get().enqueueNext(track("n"))],
    ["the next song went", () => get().removeByIds(["b"])],
  ])("does nothing once %s", (_, change) => {
    get().setQueue(tracks("a", "b", "c"), 0);
    change();
    const before = ids();
    expect(get().insertMixedIn("a", "b", tracks("m"))).toBe(0);
    expect(ids()).toEqual(before);
  });

  test("never queues a song twice", () => {
    get().setQueue(tracks("a", "b", "c"), 0);
    expect(get().insertMixedIn("a", "b", tracks("c", "m"))).toBe(1);
    expect(ids()).toEqual(["a", "m", "b", "c"]);
  });

  test("stays behind what the listener queues to play next", () => {
    get().setQueue(tracks("a", "b"), 0);
    get().insertMixedIn("a", "b", tracks("m"));
    get().enqueueNext(track("n"));
    expect(ids()).toEqual(["a", "n", "m", "b"]);
  });
});

describe("mixed-in songs in a full queue", () => {
  test("never cost the listener one of their own over a whole pass", () => {
    const own = Array.from({ length: MAX_QUEUE_TRACKS }, (_, i) => `t${i}`);
    get().setQueue(tracks(...own), 0);
    get().setRepeatMode("all");
    let added = 0;
    for (let i = 0; i < own.length - 1; i++) {
      const batch = tracks(`m${i}a`, `m${i}b`, `m${i}c`);
      added += get().insertMixedIn(own[i], own[i + 1], batch);
      expect(get().queue.length).toBeLessThanOrEqual(MAX_QUEUE_TRACKS + 3);
      get().setCurrentIndex(ids().indexOf(own[i + 1]));
    }
    expect(added).toBe((own.length - 1) * 3);
    expect(get().getCurrent()?.id).toBe(own[own.length - 1]);
    get().next();
    expect(ids()).toEqual(own);
  });
});

describe("a mixed-in song the listener moves", () => {
  test("becomes one of theirs", () => {
    const own = track("a");
    expect(claimMixedIn(own)).toBe(own);
    expect(
      claimMixedIn(track("m", { autoQueued: true, mixedIn: true })),
    ).toEqual(track("m"));
  });
});

describe("mixed-in songs and shuffle", () => {
  test("turning shuffle off doesn't bring back those already played", () => {
    const mixed = { autoQueued: true, mixedIn: true as const };
    useQueue.setState({
      queue: [
        track("c"),
        track("m1", mixed),
        track("a"),
        track("m2", mixed),
        track("b"),
        track("d"),
      ],
      currentIndex: 4,
      shuffle: true,
      originalOrderIds: ["a", "m2", "b", "c", "m1", "d"],
    });
    get().setShuffle(false);
    expect(ids()).toEqual(["a", "m2", "b", "c", "d"]);
    expect(get().getCurrent()?.id).toBe("b");
  });

  test("turning shuffle off keeps a played one with the song it followed", () => {
    get().setQueue(tracks("a", "b", "c", "d"), 0);
    get().setShuffle(true);
    const [, second] = ids();
    get().insertMixedIn("a", second, tracks("m"));
    get().setCurrentIndex(1);
    expect(get().getCurrent()?.id).toBe("m");

    get().setShuffle(false);
    expect(ids()).toEqual(["a", "m", "b", "c", "d"]);
    expect(get().getCurrent()?.id).toBe("m");
  });

  test.each([true, false])(
    "switching shuffle (to %s) drops those still ahead",
    (enabled) => {
      get().setQueue(tracks("a", "b", "c"), 0);
      if (!enabled) get().setShuffle(true);
      get().insertMixedIn("a", ids()[1], tracks("m"));
      expect(ids()).toContain("m");
      get().setShuffle(enabled);
      expect(ids().sort()).toEqual(["a", "b", "c"]);
      expect(get().originalOrderIds ?? []).not.toContain("m");
    },
  );
});

describe("mixed-in songs over a repeat-all pass", () => {
  test.each([false, true])(
    "each pass starts without them (shuffle %s)",
    (on) => {
      get().setQueue(tracks("a", "b", "c"), 0);
      get().setRepeatMode("all");
      get().setShuffle(on);
      get().insertMixedIn("a", ids()[1], tracks("m"));
      get().setCurrentIndex(3);
      get().next();
      expect(get().currentIndex).toBe(0);
      expect(ids().sort()).toEqual(["a", "b", "c"]);
    },
  );

  test("what comes next is announced without them", () => {
    const mixed = { autoQueued: true, mixedIn: true as const };
    get().setQueue(
      [track("m0", mixed), track("a"), track("m", mixed), track("b")],
      3,
    );
    get().setRepeatMode("all");
    expect(peekNextTracks(3).map((t) => t.id)).toEqual(["a", "b"]);
    const announced = peekNextTrack()?.id;
    get().next();
    expect(get().getCurrent()?.id).toBe(announced);
  });

  test("a queue without any is left untouched by the wrap", () => {
    get().setQueue(tracks("a", "b"), 1);
    get().setRepeatMode("all");
    const before = get().queue;
    get().next();
    expect(get().queue).toBe(before);
  });
});

describe("removeUpcomingMixedIn", () => {
  test("drops those ahead, and keeps the one playing and those played", () => {
    get().setQueue(
      [
        track("a"),
        track("m1", { mixedIn: true }),
        track("m2", { mixedIn: true }),
        track("m3", { mixedIn: true }),
        track("b"),
      ],
      2,
    );
    get().removeUpcomingMixedIn();
    expect(ids()).toEqual(["a", "m1", "m2", "b"]);
    expect(get().getCurrent()?.id).toBe("m2");
  });
});

describe("replaceAutoTail", () => {
  const radio = () => [
    track("a"),
    track("r1", { autoQueued: true }),
    track("r2", { autoQueued: true }),
  ];

  test("swaps radio and endless songs, not the listener's own", () => {
    get().setQueue(radio(), 0);
    get().enqueueNext(track("mine"));
    get().replaceAutoTail("mine", tracks("n1", "n2"));
    expect(ids()).toEqual(["a", "mine", "n1", "n2"]);
  });

  test("leaves a queue that changed meanwhile alone", () => {
    get().setQueue(radio(), 0);
    get().replaceAutoTail("gone", tracks("n1"));
    expect(ids()).toEqual(["a", "r1", "r2"]);
  });

  test("keeps what playback reached while the new songs loaded", () => {
    get().setQueue(radio(), 0);
    get().setCurrentIndex(1);
    get().replaceAutoTail("a", tracks("n1", "r1"));
    expect(ids()).toEqual(["a", "r1", "n1"]);
    expect(get().getCurrent()?.id).toBe("r1");
  });

  test("a mixed-in song isn't part of that tail", () => {
    const queue = [
      track("a"),
      track("m", { autoQueued: true, mixedIn: true }),
      track("b"),
      track("r", { autoQueued: true }),
    ];
    expect(replaceableAutoTail(queue, 0).map((t) => t.id)).toEqual(["r"]);
  });
});
