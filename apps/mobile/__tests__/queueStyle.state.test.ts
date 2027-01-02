import {
  effectiveQueueStyle,
  queueStyleState,
  queueStyleSupport,
  tailStyleOf,
} from "@/services/queueStyle/styles";
import { mixOutlook, type Transition } from "@/services/queueStyle/transitions";
import type { QueueTrack } from "@/stores/queue";

const state = (overrides: Partial<Parameters<typeof queueStyleState>[0]>) =>
  queueStyleState({
    enabled: true,
    songsBetween: 1,
    endless: false,
    online: true,
    repeatMode: "off",
    jukebox: false,
    playingOther: false,
    mix: "pending",
    ...overrides,
  });

describe("queueStyleState", () => {
  it("says nothing while the feature is off", () => {
    expect(state({ enabled: false, online: false })).toEqual({
      active: false,
      between: false,
      inserting: false,
      atEnd: false,
      paused: null,
    });
  });

  it.each([
    [{}, { between: true, atEnd: false }],
    [{ endless: true }, { between: true, atEnd: true }],
    [
      { songsBetween: 0, endless: true },
      { between: false, atEnd: true },
    ],
    [
      { repeatMode: "all", endless: true },
      { between: true, atEnd: false },
    ],
    [
      { jukebox: true, endless: true },
      { between: false, atEnd: true },
    ],
    [
      { mix: "none", endless: true },
      { between: false, atEnd: true },
    ],
    [{ mix: "queued" }, { between: true, inserting: false, atEnd: false }],
  ] as const)("is active for %j", (overrides, expected) => {
    expect(state(overrides)).toEqual({
      active: true,
      inserting: expected.between,
      paused: null,
      ...expected,
    });
  });

  it.each([
    [{ playingOther: true }, "notMusic"],
    [{ online: false }, "offline"],
    [{ songsBetween: 0 }, "nothingSelected"],
    [{ repeatMode: "one", endless: true }, "repeatOne"],
    [{ songsBetween: 0, endless: true, repeatMode: "all" }, "repeatAll"],
    [{ jukebox: true }, "jukebox"],
    [{ jukebox: true, endless: true, repeatMode: "all" }, "jukeboxRepeatAll"],
    [{ mix: "none" }, "nothingLeft"],
    [{ mix: "none", endless: true, repeatMode: "all" }, "nothingLeft"],
  ] as const)("is paused for %j", (overrides, paused) => {
    expect(state(overrides)).toEqual({
      active: false,
      between: false,
      inserting: false,
      atEnd: false,
      paused,
    });
  });
});

describe("mixOutlook", () => {
  const song = (id: string, extra: Partial<QueueTrack> = {}): QueueTrack => ({
    id,
    url: id,
    ...extra,
  });
  const auto = { autoQueued: true };
  const mixed = { autoQueued: true, mixedIn: true as const };
  const outlook = (
    queue: QueueTrack[],
    {
      at = 0,
      repeatMode = "off" as "off" | "all",
      settled = null as Transition | null,
    } = {},
  ) => mixOutlook({ queue, currentIndex: at, repeatMode }, settled);

  it("has songs to add while two of the listener's follow each other", () => {
    expect(outlook([song("a"), song("b")])).toBe("pending");
    expect(outlook([])).toBe("pending");
  });

  it("has none in a radio, on the last song or before a lone play next", () => {
    expect(outlook([song("a"), song("r", auto), song("r2", auto)])).toBe(
      "none",
    );
    expect(outlook([song("a"), song("b")], { at: 1 })).toBe("none");
    expect(outlook([song("a"), song("x", { queuedManually: true })])).toBe(
      "none",
    );
  });

  it("waits for the songs queued to play next, then goes on", () => {
    const queue = [song("a"), song("x", { queuedManually: true }), song("b")];
    expect(outlook(queue)).toBe("pending");
  });

  it("tells songs already added from songs to come", () => {
    const queue = [song("a"), song("m", mixed), song("b")];
    expect(outlook(queue)).toBe("queued");
    expect(outlook(queue, { at: 1 })).toBe("none");
    expect(outlook([...queue, song("c")])).toBe("pending");
  });

  it("has more to add on the next repeat-all pass", () => {
    const queue = [song("a"), song("m", mixed), song("b")];
    expect(outlook(queue, { at: 2, repeatMode: "all" })).toBe("pending");
  });

  it("counts a transition it is done with only once", () => {
    const settled = { afterId: "a", beforeId: "b" };
    expect(outlook([song("a"), song("b")], { settled })).toBe("none");
    expect(outlook([song("a"), song("b"), song("c")], { settled })).toBe(
      "pending",
    );
  });
});

describe("style support", () => {
  it("falls back to similar on a server that can't do the pick", () => {
    const plain = queueStyleSupport({ songLists: false, sonic: false });
    expect(effectiveQueueStyle("path", plain)).toBe("similar");
    expect(effectiveQueueStyle("sameDecade", plain)).toBe("similar");
    expect(effectiveQueueStyle("sameArtist", plain)).toBe("sameArtist");
  });

  it("keeps the pick where the server can do it", () => {
    const full = queueStyleSupport({ songLists: true, sonic: true });
    expect(effectiveQueueStyle("path", full)).toBe("path");
    expect(effectiveQueueStyle("sameDecade", full)).toBe("sameDecade");
  });

  it("ends the queue on similar songs when off or on a path", () => {
    expect(tailStyleOf(null)).toBe("similar");
    expect(tailStyleOf("path")).toBe("similar");
    expect(tailStyleOf("eclectic")).toBe("eclectic");
  });
});
