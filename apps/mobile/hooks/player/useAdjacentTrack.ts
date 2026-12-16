import useQueue from "@/stores/queue";

// What a skip in that direction lands on, wrapping when the queue repeats.
export function useAdjacentTrack(step: 1 | -1) {
  return useQueue((store) => {
    const { queue, currentIndex, repeatMode } = store;
    if (currentIndex == null || queue.length === 0) return null;
    const index =
      repeatMode === "all"
        ? (currentIndex + step + queue.length) % queue.length
        : currentIndex + step;
    return queue[index] ?? null;
  });
}
