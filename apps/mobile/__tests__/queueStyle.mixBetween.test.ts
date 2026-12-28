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
let mockJukebox = false;
jest.mock("@/stores/jukebox", () => ({
  __esModule: true,
  default: { getState: () => ({ active: mockJukebox }) },
}));
let mockOnline = true;
jest.mock("@/services/network", () => ({
  getIsEffectivelyOnline: () => mockOnline,
}));
const mockReportError = jest.fn();
jest.mock("@/services/errorReporting", () => ({
  reportError: (...args: unknown[]) => mockReportError(...args),
}));
jest.mock("@/config/i18n", () => ({
  __esModule: true,
  default: { t: (key: string) => key, language: "en" },
  applyZodLocale: jest.fn(),
}));
const mockFetchSongsBetween = jest.fn();
jest.mock("@/services/queueStyle/candidates", () => ({
  fetchSongsBetween: (...args: unknown[]) => mockFetchSongsBetween(...args),
}));
const mockFetchEndlessExtension = jest.fn();
jest.mock("@/services/endlessRadio", () => ({
  fetchEndlessExtension: (...args: unknown[]) =>
    mockFetchEndlessExtension(...args),
}));
jest.mock("@/services/queueStyle/current", () => ({
  currentQueueStyle: () => {
    const { useAppBase } = jest.requireActual("@/stores/app");
    const { queueStyleEnabled, queueStyle } = useAppBase.getState();
    return queueStyleEnabled ? queueStyle : null;
  },
}));
jest.mock("@/utils/childToTrack", () => ({
  childToTrack: (child: { id: string }) => ({ ...child, url: child.id }),
}));

import { holdMixing } from "@/services/queueStyle/hold";
import { maybeMixBetween } from "@/services/queueStyle/mixBetween";
import { useAppBase } from "@/stores/app";
import useQueue, { type QueueTrack } from "@/stores/queue";
import { useSettledTransition } from "@/stores/queueStyleTransition";

const track = (id: string, extra: Partial<QueueTrack> = {}): QueueTrack => ({
  id,
  url: id,
  ...extra,
});
const get = () => useQueue.getState();
const ids = () => get().queue.map((t) => t.id);
const flush = () => new Promise((resolve) => setImmediate(resolve));
const tick = async (position = 5) => {
  maybeMixBetween(position);
  await flush();
};
let run = 0;
// Ids of their own per test: the module remembers the transition it handled.
const own = (...names: string[]) => names.map((name) => `${name}${run}`);
const play = (queue: QueueTrack[], index = 0) => get().setQueue(queue, index);

beforeAll(async () => {
  await useAppBase.persist.rehydrate();
});

beforeEach(async () => {
  run += 1;
  mockJukebox = false;
  mockOnline = true;
  get().clearQueue();
  useQueue.setState({ repeatMode: "off", shuffle: false, removePlayed: false });
  useAppBase.setState({
    queueStyleEnabled: true,
    queueStyle: "similar",
    queueStyleSongsBetween: 1,
  });
  await flush();
  jest.clearAllMocks();
  mockFetchSongsBetween.mockReset().mockResolvedValue([{ id: "m" }]);
  mockFetchEndlessExtension.mockReset().mockResolvedValue([]);
});

describe("maybeMixBetween", () => {
  test("adds songs once per transition, a few seconds in", async () => {
    const [a, b] = own("a", "b");
    play([track(a), track(b)]);
    await tick(1);
    expect(mockFetchSongsBetween).not.toHaveBeenCalled();
    await tick();
    await tick(6);
    expect(mockFetchSongsBetween).toHaveBeenCalledTimes(1);
    expect(ids()).toEqual([a, "m", b]);
  });

  test("a song swiped away isn't replaced", async () => {
    const [a, b] = own("a", "b");
    play([track(a), track(b)]);
    await tick();
    get().removeAtIndices([1]);
    await tick(8);
    expect(ids()).toEqual([a, b]);
    expect(mockFetchSongsBetween).toHaveBeenCalledTimes(1);
  });

  test("songs the app added never bring in more", async () => {
    const [a, b, c] = own("a", "b", "c");
    play([track(a), track(b), track(c)]);
    await tick();
    get().next();
    expect(get().getCurrent()?.id).toBe("m");
    await tick();
    expect(mockFetchSongsBetween).toHaveBeenCalledTimes(1);
    get().next();
    mockFetchSongsBetween.mockResolvedValue([{ id: "m2" }]);
    await tick();
    expect(ids()).toEqual([a, "m", b, "m2", c]);
  });

  test("drops an answer that lands after the track changed", async () => {
    const [a, b, c] = own("a", "b", "c");
    let resolve: (songs: { id: string }[]) => void = () => {};
    mockFetchSongsBetween.mockReturnValueOnce(
      new Promise((r) => {
        resolve = r;
      }),
    );
    play([track(a), track(b), track(c)]);
    maybeMixBetween(5);
    get().next();
    maybeMixBetween(0);
    resolve([{ id: "late" }]);
    await flush();
    expect(ids()).toEqual([a, b, c]);
  });

  test.each<[string, () => () => void]>([
    [
      "the phone went offline",
      () => {
        mockOnline = false;
        return () => {
          mockOnline = true;
        };
      },
    ],
    [
      "the song was put on repeat",
      () => {
        get().setRepeatMode("one");
        return () => get().setRepeatMode("off");
      },
    ],
    ["the queue is being edited", () => holdMixing()],
  ])("waits when an answer lands after %s", async (_, arrange) => {
    const [a, b] = own("a", "b");
    play([track(a), track(b)]);
    maybeMixBetween(5);
    const undo = arrange();
    await flush();
    await tick();
    expect(ids()).toEqual([a, b]);
    undo();
    await tick();
    expect(ids()).toEqual([a, "m", b]);
  });

  test("replaces the song a shuffle toggle took out", async () => {
    const [a, b] = own("a", "b");
    play([track(a), track(b)]);
    await tick();
    get().setShuffle(true);
    get().setShuffle(false);
    expect(ids()).toEqual([a, b]);
    await tick();
    expect(ids()).toEqual([a, "m", b]);
  });

  test("tells when it is done with a transition", async () => {
    const [a, b, c] = own("a", "b", "c");
    const settled = () => useSettledTransition.getState().settled;
    mockFetchSongsBetween.mockResolvedValue([]);
    play([track(a), track(b), track(c)]);
    maybeMixBetween(5);
    expect(settled()).toBeNull();
    await flush();
    expect(settled()).toEqual({ afterId: a, beforeId: b });
    get().next();
    maybeMixBetween(0);
    expect(settled()).toBeNull();
  });

  test("mixes again on the next repeat-all pass", async () => {
    const [a, b] = own("a", "b");
    useQueue.setState({ repeatMode: "all" });
    play([track(a), track(b)]);
    await tick();
    get().next();
    await tick();
    get().next();
    await tick();
    get().next();
    expect(ids()).toEqual([a, b]);
    await tick();
    expect(ids()).toEqual([a, "m", b]);
    expect(mockFetchSongsBetween).toHaveBeenCalledTimes(2);
  });

  test.each<[string, () => void]>([
    [
      "the style is off",
      () => useAppBase.setState({ queueStyleEnabled: false }),
    ],
    [
      "no songs are wanted between",
      () => useAppBase.setState({ queueStyleSongsBetween: 0 }),
    ],
    [
      "the jukebox plays",
      () => {
        mockJukebox = true;
      },
    ],
    [
      "offline",
      () => {
        mockOnline = false;
      },
    ],
    ["a song repeats", () => useQueue.setState({ repeatMode: "one" })],
  ])("does nothing while %s", async (_, arrange) => {
    const [a, b] = own("a", "b");
    play([track(a), track(b)]);
    arrange();
    await tick();
    expect(mockFetchSongsBetween).not.toHaveBeenCalled();
  });

  test.each<[string, Partial<QueueTrack>, Partial<QueueTrack>]>([
    ["a podcast is playing", { source: "podcast" }, {}],
    ["a podcast is next", {}, { source: "podcast" }],
    ["a radio station is playing", { isRadio: true }, {}],
    ["radio songs follow", {}, { autoQueued: true }],
    ["the listener chose what plays next", {}, { queuedManually: true }],
  ])("does nothing when %s", async (_, current, next) => {
    const [a, b] = own("a", "b");
    play([track(a, current), track(b, next)]);
    await tick();
    expect(mockFetchSongsBetween).not.toHaveBeenCalled();
  });
});

describe("changing the settings", () => {
  test("a new style replaces the song waiting to play", async () => {
    const [a, b] = own("a", "b");
    play([track(a), track(b)]);
    await tick();
    mockFetchSongsBetween.mockResolvedValue([{ id: "d" }]);
    useAppBase.getState().pickQueueStyle("sameDecade");
    expect(ids()).toEqual([a, b]);
    await tick(9);
    expect(ids()).toEqual([a, "d", b]);
  });

  test("turning it off takes the waiting song out", async () => {
    const [a, b] = own("a", "b");
    play([track(a), track(b)]);
    await tick();
    useAppBase.getState().setQueueStyleEnabled(false);
    await tick(9);
    expect(ids()).toEqual([a, b]);
  });

  test("a new style swaps the radio songs ahead", async () => {
    const [a] = own("a");
    play([track(a), track("r1", { autoQueued: true })]);
    mockFetchEndlessExtension.mockResolvedValue([
      track("n1", { autoQueued: true }),
    ]);
    useAppBase.getState().pickQueueStyle("sameArtist");
    await flush();
    expect(ids()).toEqual([a, "n1"]);
  });

  test("keeps the radio songs when the new style found none", async () => {
    const [a] = own("a");
    play([track(a), track("r1", { autoQueued: true })]);
    useAppBase.getState().pickQueueStyle("sameArtist");
    await flush();
    expect(mockFetchEndlessExtension).toHaveBeenCalledTimes(1);
    expect(ids()).toEqual([a, "r1"]);
  });

  test("a change that sounds the same leaves the radio songs alone", async () => {
    const [a] = own("a");
    play([track(a), track("r1", { autoQueued: true })]);
    useAppBase.getState().pickQueueStyle("path");
    useAppBase.getState().setQueueStyleEnabled(false);
    await flush();
    expect(mockFetchEndlessExtension).not.toHaveBeenCalled();
  });

  test("a new style still lands when the track changed meanwhile", async () => {
    const [a] = own("a");
    play([
      track(a),
      track("r1", { autoQueued: true }),
      track("r2", { autoQueued: true }),
    ]);
    mockFetchEndlessExtension.mockResolvedValue([
      track("n1", { autoQueued: true }),
    ]);
    useAppBase.getState().pickQueueStyle("eclectic");
    get().next();
    await flush();
    expect(ids()).toEqual([a, "r1", "n1"]);
  });

  test("going back to similar by way of off swaps the radio songs", async () => {
    const [a] = own("a");
    useAppBase.setState({ queueStyle: "sameArtist" });
    await flush();
    play([
      track(a),
      track("r1", { autoQueued: true, pickedStyle: "sameArtist" }),
    ]);
    mockFetchEndlessExtension.mockResolvedValue([
      track("n1", { autoQueued: true }),
    ]);
    useAppBase.getState().setQueueStyleEnabled(false);
    await flush();
    expect(ids()).toEqual([a, "r1"]);
    useAppBase.getState().pickQueueStyle("similar");
    await flush();
    expect(ids()).toEqual([a, "n1"]);
  });

  test("leaves the queue alone on the jukebox", async () => {
    const [a, b] = own("a", "b");
    play([track(a), track(b)]);
    await tick();
    mockJukebox = true;
    useAppBase.getState().pickQueueStyle("eclectic");
    expect(ids()).toEqual([a, "m", b]);
  });
});
