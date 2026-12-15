import { createContext } from "react";

export const HomeSectionIdContext = createContext<string | null>(null);

const IDLE_DELAY_MS = 400;
// iOS skips onMomentumScrollEnd when a tap stops a fling.
const MOMENTUM_TIMEOUT_MS = 3000;

let focused = false;
let scrolling = false;
let viewable: string[] = [];
let idleTimer: ReturnType<typeof setTimeout> | null = null;
let momentumTimer: ReturnType<typeof setTimeout> | null = null;
let frame: number | null = null;
const pending = new Map<string, () => void>();

function stop() {
  if (idleTimer !== null) clearTimeout(idleTimer);
  idleTimer = null;
  if (frame !== null) cancelAnimationFrame(frame);
  frame = null;
}

function clearMomentumTimer() {
  if (momentumTimer !== null) clearTimeout(momentumTimer);
  momentumTimer = null;
}

function nextReady(): string | undefined {
  return viewable.find((id) => pending.has(id));
}

function expandNext() {
  frame = null;
  const id = nextReady();
  if (id === undefined) return;
  const expand = pending.get(id);
  pending.delete(id);
  expand?.();
  if (nextReady() !== undefined) frame = requestAnimationFrame(expandNext);
}

function scheduleWhenIdle() {
  stop();
  if (!focused || scrolling || nextReady() === undefined) return;
  idleTimer = setTimeout(() => {
    idleTimer = null;
    expandNext();
  }, IDLE_DELAY_MS);
}

function setScrolling(active: boolean) {
  scrolling = active;
  if (active) stop();
  else scheduleWhenIdle();
}

export const homeScrollActivity = {
  onScrollBeginDrag: () => {
    clearMomentumTimer();
    setScrolling(true);
  },
  onScrollEndDrag: () => setScrolling(false),
  onMomentumScrollBegin: () => {
    clearMomentumTimer();
    momentumTimer = setTimeout(() => {
      momentumTimer = null;
      setScrolling(false);
    }, MOMENTUM_TIMEOUT_MS);
    setScrolling(true);
  },
  onMomentumScrollEnd: () => {
    clearMomentumTimer();
    setScrolling(false);
  },
};

export function setHomeScreenFocused(isFocused: boolean) {
  focused = isFocused;
  clearMomentumTimer();
  scrolling = false;
  if (isFocused) scheduleWhenIdle();
  else stop();
}

export function setViewableHomeSections(ids: string[]) {
  viewable = ids;
  if (frame === null) scheduleWhenIdle();
}

export function requestCarouselWarmup(
  id: string,
  expand: () => void,
): () => void {
  pending.set(id, expand);
  if (frame === null) scheduleWhenIdle();
  return () => {
    if (pending.get(id) === expand) pending.delete(id);
  };
}
