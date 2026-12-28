import { repeatPass } from "@/services/queueStyle/repeatPass";
import useQueue from "@/stores/queue";

// What a skip in that direction lands on, wrapping when the queue repeats.
export function useAdjacentTrack(step: 1 | -1) {
  return useQueue((store) => {
    const { queue, currentIndex, repeatMode } = store;
    if (currentIndex == null || queue.length === 0) return null;
    const track = queue[currentIndex + step];
    if (track || repeatMode !== "all") return track ?? null;
    return step === 1 ? repeatPass(queue)[0] : queue[queue.length - 1];
  });
}
