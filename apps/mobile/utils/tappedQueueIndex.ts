import type { QueueTrack } from "@/stores/queue";

// The queue can move between a remote screen (car, watch) drawing a row and its
// tap landing here, so the tapped track wins over the index when they disagree.
export function tappedQueueIndex(
  queue: QueueTrack[],
  index: number,
  id: string,
): number | null {
  if (queue[index]?.id === id) return index;
  let closest: number | null = null;
  queue.forEach((track, i) => {
    if (
      track.id === id &&
      (closest == null || Math.abs(i - index) < Math.abs(closest - index))
    ) {
      closest = i;
    }
  });
  return closest;
}
