import { repeatPass } from "@/services/queueStyle/repeatPass";
import type { QueueTrack } from "@/stores/queue";
import { isLibraryTrack } from "@/utils/trackSource";

export type Transition = { afterId: string; beforeId: string };

/**
 * What a queue style still has to do between the songs ahead: `pending` when
 * it will add more, `queued` when all it will add is already there.
 */
export type MixOutlook = "pending" | "queued" | "none";

// Songs the app added never call for more, and the "Play next" lane plays
// through first.
export function canMixBetween(
  current: QueueTrack | undefined,
  next: QueueTrack | undefined,
): boolean {
  return (
    isLibraryTrack(current) &&
    isLibraryTrack(next) &&
    !current.autoQueued &&
    !next.autoQueued &&
    !next.queuedManually
  );
}

const hasOpenPair = (
  queue: readonly QueueTrack[],
  from = 0,
  settled: Transition | null = null,
) =>
  queue.some(
    (track, i) =>
      i >= from &&
      canMixBetween(track, queue[i + 1]) &&
      !(
        i === from &&
        track.id === settled?.afterId &&
        queue[i + 1].id === settled.beforeId
      ),
  );

/** `settled` is the transition already looked after, if it is the current one. */
export function mixOutlook(
  {
    queue,
    currentIndex,
    repeatMode,
  }: {
    queue: QueueTrack[];
    currentIndex: number | null;
    repeatMode: "off" | "all" | "one";
  },
  settled: Transition | null,
): MixOutlook {
  if (queue.length === 0) return "pending";
  const from = currentIndex ?? 0;
  if (hasOpenPair(queue, from, settled)) return "pending";
  if (repeatMode === "all" && hasOpenPair(repeatPass(queue))) return "pending";
  return queue.some((track, i) => i > from && track.mixedIn)
    ? "queued"
    : "none";
}
