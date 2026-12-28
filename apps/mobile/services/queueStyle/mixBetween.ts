import { fetchEndlessExtension } from "@/services/endlessRadio";
import { reportError } from "@/services/errorReporting";
import { getIsEffectivelyOnline } from "@/services/network";
import { fetchSongsBetween } from "@/services/queueStyle/candidates";
import { currentQueueStyle } from "@/services/queueStyle/current";
import { isMixingHeld } from "@/services/queueStyle/hold";
import { type TailStyle, tailStyleOf } from "@/services/queueStyle/styles";
import { canMixBetween } from "@/services/queueStyle/transitions";
import { useAppBase } from "@/stores/app";
import useJukebox from "@/stores/jukebox";
import useQueue, { replaceableAutoTail } from "@/stores/queue";
import { useSettledTransition } from "@/stores/queueStyleTransition";
import { childToTrack } from "@/utils/childToTrack";
import { isLibraryTrack } from "@/utils/trackSource";

// Skipping through a queue shouldn't cost the server a search per track.
const SETTLE_SECONDS = 3;

// The transition already looked after, so a song the listener swiped away isn't
// replaced and an empty answer isn't asked for again on every status tick.
let handledTransition: string | null = null;
let watchedId: string | null = null;

function forgetTransition() {
  handledTransition = null;
  if (useSettledTransition.getState().settled) {
    useSettledTransition.setState({ settled: null });
  }
}

// On the jukebox, anything but an append makes the server reload the track it
// is playing.
const canMixNow = () =>
  !useJukebox.getState().active &&
  getIsEffectivelyOnline() &&
  useQueue.getState().repeatMode !== "one" &&
  !isMixingHeld();

/**
 * Adds songs between the current track and the next one, a few seconds into the
 * current one. Called on every progress tick of whichever output is playing.
 */
export function maybeMixBetween(position: number): void {
  const currentId = useQueue.getState().getCurrent()?.id ?? null;
  if (currentId !== watchedId) {
    watchedId = currentId;
    forgetTransition();
  }
  if (position < SETTLE_SECONDS) return;
  const { queueStyleSongsBetween: count } = useAppBase.getState();
  const style = currentQueueStyle();
  if (!style || count === 0 || !canMixNow()) return;
  const { queue, currentIndex } = useQueue.getState();
  if (currentIndex == null) return;
  const current = queue[currentIndex];
  const next = queue[currentIndex + 1];
  if (!canMixBetween(current, next)) return;
  const key = [current.id, next.id, style, count].join("|");
  if (key === handledTransition) return;
  handledTransition = key;

  const settle = () =>
    useSettledTransition.setState({
      settled: { afterId: current.id, beforeId: next.id },
    });
  fetchSongsBetween(
    style,
    { seed: current, queue, at: currentIndex + 1, count },
    next,
  )
    .then((songs) => {
      if (handledTransition !== key) return;
      if (!canMixNow()) {
        forgetTransition();
        return;
      }
      useQueue
        .getState()
        .insertMixedIn(current.id, next.id, songs.map(childToTrack));
      settle();
    })
    .catch((error) => {
      reportError(error, {
        area: "player",
        endpoint: "queueStyleBetween",
        extra: { seedId: current.id, style },
      });
      if (handledTransition === key) settle();
    });
}

const currentTailStyle = (): TailStyle => tailStyleOf(currentQueueStyle());

// Radio and endless playback queue twenty songs at a time, so without this a
// new style would only be heard once the old one's songs had run out. The swap
// waits for the new songs: a failed fetch leaves the music that was there.
async function refreshAutoTail(): Promise<void> {
  if (useJukebox.getState().active || !getIsEffectivelyOnline()) return;
  const { queue, currentIndex } = useQueue.getState();
  const style = currentTailStyle();
  const tail = new Set(replaceableAutoTail(queue, currentIndex));
  if ([...tail].every((t) => (t.pickedStyle ?? "similar") === style)) return;
  const kept = queue.filter((track) => !tail.has(track));
  const seed = kept[kept.length - 1];
  if (!isLibraryTrack(seed)) return;
  const tracks = await fetchEndlessExtension(seed, { kept });
  if (tracks.length === 0 || currentTailStyle() !== style) return;
  if (useJukebox.getState().active) return;
  useQueue.getState().replaceAutoTail(seed.id, tracks);
}

// The order ahead changed, and with it the songs that were waiting there.
useQueue.subscribe((state, prev) => {
  if (state.shuffle !== prev.shuffle) forgetTransition();
});

useAppBase.subscribe((state, prev) => {
  if (
    state.queueStyleEnabled === prev.queueStyleEnabled &&
    state.queueStyle === prev.queueStyle &&
    state.queueStyleSongsBetween === prev.queueStyleSongsBetween
  ) {
    return;
  }
  // Settings read back from disk are not a change of mind.
  if (!useAppBase.persist.hasHydrated()) return;
  forgetTransition();
  // On the jukebox a removal ahead reloads the playing track.
  if (!useJukebox.getState().active) {
    useQueue.getState().removeUpcomingMixedIn();
  }
  if (state.queueStyleEnabled) {
    refreshAutoTail().catch((error) => {
      reportError(error, { area: "player", endpoint: "queueStyleTail" });
    });
  }
});
