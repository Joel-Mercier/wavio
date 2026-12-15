type Warmup = typeof import("@/components/home/sections/carouselWarmup");

let warmup: Warmup;

const FRAME_MS = 16;

beforeEach(() => {
  jest.useFakeTimers();
  // React Native's jest setup runs animation frames as 0 ms timeouts.
  jest
    .spyOn(global, "requestAnimationFrame")
    .mockImplementation((cb) =>
      Number(setTimeout(() => cb(Date.now()), FRAME_MS)),
    );
  jest
    .spyOn(global, "cancelAnimationFrame")
    .mockImplementation((id) => clearTimeout(id));
  jest.isolateModules(() => {
    warmup = require("@/components/home/sections/carouselWarmup");
  });
  warmup.setHomeScreenFocused(true);
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

const nextFrame = () => jest.advanceTimersByTime(FRAME_MS);
const dragStart = () => warmup.homeScrollActivity.onScrollBeginDrag();
const dragEnd = () => warmup.homeScrollActivity.onScrollEndDrag();

test("expands a row in view once the list has been still for a moment", () => {
  const expand = jest.fn();
  warmup.setViewableHomeSections(["a"]);
  warmup.requestCarouselWarmup("a", expand);
  jest.advanceTimersByTime(399);
  expect(expand).not.toHaveBeenCalled();
  jest.advanceTimersByTime(1);
  expect(expand).toHaveBeenCalledTimes(1);
});

test("leaves rows out of view alone until they come into view", () => {
  const expand = jest.fn();
  warmup.setViewableHomeSections(["a"]);
  warmup.requestCarouselWarmup("b", expand);
  jest.advanceTimersByTime(2000);
  expect(expand).not.toHaveBeenCalled();
  warmup.setViewableHomeSections(["a", "b"]);
  jest.advanceTimersByTime(400);
  expect(expand).toHaveBeenCalledTimes(1);
});

test("a row that asks before the list reports it in view still runs", () => {
  const expand = jest.fn();
  warmup.requestCarouselWarmup("a", expand);
  warmup.setViewableHomeSections(["a"]);
  jest.advanceTimersByTime(400);
  expect(expand).toHaveBeenCalledTimes(1);
});

test("expands one row per frame, top to bottom", () => {
  const calls: string[] = [];
  warmup.requestCarouselWarmup("c", () => calls.push("c"));
  warmup.requestCarouselWarmup("a", () => calls.push("a"));
  warmup.requestCarouselWarmup("b", () => calls.push("b"));
  warmup.setViewableHomeSections(["a", "b", "c"]);
  jest.advanceTimersByTime(400);
  expect(calls).toEqual(["a"]);
  nextFrame();
  expect(calls).toEqual(["a", "b"]);
  nextFrame();
  expect(calls).toEqual(["a", "b", "c"]);
});

test("waits while the home list scrolls, then starts over once it settles", () => {
  const expand = jest.fn();
  warmup.setViewableHomeSections(["a"]);
  dragStart();
  warmup.requestCarouselWarmup("a", expand);
  jest.advanceTimersByTime(2000);
  expect(expand).not.toHaveBeenCalled();
  dragEnd();
  jest.advanceTimersByTime(399);
  dragStart();
  jest.advanceTimersByTime(2000);
  expect(expand).not.toHaveBeenCalled();
  dragEnd();
  jest.advanceTimersByTime(400);
  expect(expand).toHaveBeenCalledTimes(1);
});

test("a fling whose end is never reported stops counting as scrolling", () => {
  const expand = jest.fn();
  warmup.setViewableHomeSections(["a"]);
  warmup.requestCarouselWarmup("a", expand);
  warmup.homeScrollActivity.onMomentumScrollBegin();
  jest.advanceTimersByTime(3000);
  expect(expand).not.toHaveBeenCalled();
  jest.advanceTimersByTime(400);
  expect(expand).toHaveBeenCalledTimes(1);
});

test("a finger held down keeps it waiting however long", () => {
  const expand = jest.fn();
  warmup.setViewableHomeSections(["a"]);
  warmup.requestCarouselWarmup("a", expand);
  warmup.homeScrollActivity.onMomentumScrollBegin();
  dragStart();
  jest.advanceTimersByTime(10_000);
  expect(expand).not.toHaveBeenCalled();
});

test("a scroll stops the remaining rows mid-way", () => {
  const first = jest.fn();
  const second = jest.fn();
  warmup.setViewableHomeSections(["a", "b"]);
  warmup.requestCarouselWarmup("a", first);
  warmup.requestCarouselWarmup("b", second);
  jest.advanceTimersByTime(400);
  dragStart();
  nextFrame();
  expect(first).toHaveBeenCalledTimes(1);
  expect(second).not.toHaveBeenCalled();
});

test("pauses while the home screen is covered, and resumes on return", () => {
  const expand = jest.fn();
  warmup.setViewableHomeSections(["a"]);
  warmup.requestCarouselWarmup("a", expand);
  warmup.setHomeScreenFocused(false);
  jest.advanceTimersByTime(2000);
  expect(expand).not.toHaveBeenCalled();
  warmup.setHomeScreenFocused(true);
  jest.advanceTimersByTime(400);
  expect(expand).toHaveBeenCalledTimes(1);
});

test("leaving mid-drag does not leave it stuck on return", () => {
  const expand = jest.fn();
  warmup.setViewableHomeSections(["a"]);
  warmup.requestCarouselWarmup("a", expand);
  dragStart();
  warmup.setHomeScreenFocused(false);
  warmup.setHomeScreenFocused(true);
  jest.advanceTimersByTime(400);
  expect(expand).toHaveBeenCalledTimes(1);
});

test("a cancelled request never runs", () => {
  const expand = jest.fn();
  warmup.setViewableHomeSections(["a"]);
  const cancel = warmup.requestCarouselWarmup("a", expand);
  cancel();
  jest.advanceTimersByTime(1000);
  expect(expand).not.toHaveBeenCalled();
});

test("a stale cancel does not withdraw a newer request for the same section", () => {
  const stale = jest.fn();
  const fresh = jest.fn();
  warmup.setViewableHomeSections(["a"]);
  const cancelStale = warmup.requestCarouselWarmup("a", stale);
  warmup.requestCarouselWarmup("a", fresh);
  cancelStale();
  jest.advanceTimersByTime(400);
  expect(fresh).toHaveBeenCalledTimes(1);
  expect(stale).not.toHaveBeenCalled();
});
