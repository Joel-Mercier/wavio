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

import useQueue, { type QueueTrack } from "@/stores/queue";
import {
  editedQueue,
  followQueue,
  type QueueEdit,
  startQueueEdit,
} from "@/utils/queueEdit";

const track = (id: string, extra: Partial<QueueTrack> = {}): QueueTrack => ({
  id,
  url: `url://${id}`,
  ...extra,
});
const tracks = (...list: string[]) => list.map((id) => track(id));
const get = () => useQueue.getState();
const ids = () => get().queue.map((t) => t.id);
const lane = () =>
  get()
    .queue.slice((get().currentIndex ?? -1) + 1)
    .filter((t) => t.queuedManually)
    .map((t) => t.id);

let edit: QueueEdit;
let stopFollowing = () => {};

function enter() {
  edit = startQueueEdit(get());
  stopFollowing = useQueue.subscribe((state) => {
    edit = followQueue(edit, state);
  });
}
const rows = () =>
  edit.rows.map((row) => (row.kind === "divider" ? "|" : row.track.id));
function drag(from: number, to: number) {
  const next = edit.rows.slice();
  next.splice(to, 0, ...next.splice(from, 1));
  edit = { ...edit, rows: next };
}
const remove = (at: number) => {
  edit = { ...edit, rows: edit.rows.filter((_, i) => i !== at) };
};
function done() {
  stopFollowing();
  const next = editedQueue(edit, get());
  if (next) get().setQueue(next, get().currentIndex);
}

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
afterEach(() => stopFollowing());

test("an order that wasn't touched is left alone", () => {
  get().setQueue(tracks("a", "b", "c"), 0);
  enter();
  expect(editedQueue(edit, get())).toBeNull();
});

test("moves and removals are applied", () => {
  get().setQueue(tracks("a", "b", "c", "d"), 0);
  enter();
  drag(0, 2);
  remove(0);
  expect(rows()).toEqual(["d", "b"]);
  done();
  expect(ids()).toEqual(["a", "d", "b"]);
});

describe("when the queue moves on during the edit", () => {
  test("played songs are not queued again", () => {
    get().setQueue(tracks("a", "b", "c", "d", "e"), 0);
    enter();
    drag(3, 2);
    get().next();
    get().next();
    expect(rows()).toEqual(["e", "d"]);
    done();
    expect(ids()).toEqual(["a", "b", "c", "e", "d"]);
    expect(get().currentIndex).toBe(2);
  });

  test("a removed song that plays anyway doesn't take its double along", () => {
    get().setQueue(tracks("a", "b", "c", "b"), 0);
    enter();
    remove(0);
    get().next();
    expect(rows()).toEqual(["c", "b"]);
    done();
    expect(ids()).toEqual(["a", "b", "c", "b"]);
  });

  test("going back puts the song first again", () => {
    get().setQueue(tracks("a", "b", "c"), 1);
    enter();
    get().previous();
    expect(rows()).toEqual(["b", "c"]);
    done();
    expect(ids()).toEqual(["a", "b", "c"]);
    expect(get().currentIndex).toBe(0);
  });

  test("songs added at the end are kept", () => {
    get().setQueue(tracks("a", "b", "c"), 0);
    enter();
    drag(1, 0);
    get().enqueueEnd(tracks("x", "y"));
    done();
    expect(ids()).toEqual(["a", "c", "b", "x", "y"]);
  });

  test("clearing the queue is not undone", () => {
    get().setQueue(tracks("a", "b", "c"), 0);
    enter();
    get().clearUpcoming();
    done();
    expect(ids()).toEqual(["a"]);
  });

  test("another queue replaces the rows", () => {
    get().setQueue(tracks("a", "b", "c"), 0);
    enter();
    get().playNow(tracks("x", "y", "z"), 0);
    expect(rows()).toEqual(["y", "z"]);
    done();
    expect(ids()).toEqual(["x", "y", "z"]);
  });
});

describe("the Next in queue part", () => {
  test("a song queued next during the edit joins it", () => {
    get().setQueue(tracks("a", "b"), 0);
    enter();
    get().enqueueNext(track("n"));
    expect(rows()).toEqual(["n", "|", "b"]);
    done();
    expect(ids()).toEqual(["a", "n", "b"]);
    expect(lane()).toEqual(["n"]);
  });

  test("its boundary goes once it has played through", () => {
    get().setQueue(tracks("a", "b"), 0);
    get().enqueueNext(track("n"));
    enter();
    expect(rows()).toEqual(["n", "|", "b"]);
    get().next();
    expect(rows()).toEqual(["b"]);
  });

  test("a song moved into it stays in when the rest has played", () => {
    get().setQueue(tracks("a", "b", "c"), 0);
    get().enqueueNext(track("n"));
    enter();
    drag(3, 1);
    get().next();
    expect(rows()).toEqual(["c", "|", "b"]);
    done();
    expect(ids()).toEqual(["a", "n", "c", "b"]);
    expect(lane()).toEqual(["c"]);
  });

  test("going back ends it, as it does in the live queue", () => {
    get().setQueue(tracks("z", "a", "b"), 1);
    get().addToQueue(tracks("m", "n"));
    enter();
    get().previous();
    expect(rows()).toEqual(["a", "m", "n", "b"]);
    done();
    expect(ids()).toEqual(["z", "a", "m", "n", "b"]);
    expect(lane()).toEqual([]);
  });
});

test("without edits, Done never changes what the queue became", () => {
  let seed = 7;
  const random = (n: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return Math.floor((seed / 2147483648) * n);
  };
  // Few ids, so the queue holds the same song more than once.
  const some = () => track(`t${random(6)}`);
  const changes: (() => void)[] = [
    () => get().next(),
    () => get().previous(),
    () => get().setCurrentIndex(random(get().queue.length)),
    () => get().enqueueEnd([some(), some()]),
    () => get().enqueueNext(some()),
    () => get().addToQueue(some()),
    () => get().removeAtIndices([random(get().queue.length)]),
    () => get().setRepeatMode(random(2) ? "all" : "off"),
    () => get().setShuffle(random(2) === 1),
  ];
  for (let run = 0; run < 300; run++) {
    useQueue.setState({ repeatMode: "off", shuffle: false });
    get().setQueue(Array.from({ length: 1 + random(6) }, some), 0);
    enter();
    for (let step = 0; step < 8 && get().queue.length > 0; step++) {
      changes[random(changes.length)]();
      const { currentIndex, queue } = get();
      const upcoming = queue.slice(currentIndex == null ? 0 : currentIndex + 1);
      expect(rows().filter((id) => id !== "|")).toEqual(
        upcoming.map((t) => t.id),
      );
    }
    const before = { ids: ids(), lane: lane(), at: get().currentIndex };
    if (before.ids.length > 0 && before.at !== null) {
      done();
      expect({ ids: ids(), lane: lane(), at: get().currentIndex }).toEqual(
        before,
      );
    }
    stopFollowing();
  }
});
