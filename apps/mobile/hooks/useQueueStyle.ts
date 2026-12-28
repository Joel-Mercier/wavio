import { useMemo } from "react";
import { useCapabilities } from "@/hooks/useCapabilities";
import { useIsOnline } from "@/hooks/useIsOnline";
import {
  effectiveQueueStyle,
  type QueueStyle,
  type QueueStyleState,
  type QueueStyleSupport,
  queueStyleState,
  queueStyleSupport,
} from "@/services/queueStyle/styles";
import { mixOutlook } from "@/services/queueStyle/transitions";
import useApp from "@/stores/app";
import useJukebox from "@/stores/jukebox";
import useQueue from "@/stores/queue";
import { useSettledTransition } from "@/stores/queueStyleTransition";
import {
  mayHaveExtension,
  useServerExtensionsBase,
} from "@/stores/serverExtensions";
import { isLibraryTrack } from "@/utils/trackSource";

/** Whether the queue style is adding songs right now, and if not, why. */
export function useQueueStyleState(): QueueStyleState {
  const enabled = useApp((s) => s.queueStyleEnabled);
  const songsBetween = useApp((s) => s.queueStyleSongsBetween);
  const endless = useApp((s) => s.endlessPlaybackEnabled);
  const online = useIsOnline();
  const repeatMode = useQueue((s) => s.repeatMode);
  const jukebox = useJukebox((s) => s.active);
  const playingOther = useQueue((s) => {
    const current = s.currentIndex != null ? s.queue[s.currentIndex] : null;
    return !!current && !isLibraryTrack(current);
  });
  const settled = useSettledTransition((s) => s.settled);
  const mix = useQueue((s) => mixOutlook(s, settled));
  return useMemo(
    () =>
      queueStyleState({
        enabled,
        songsBetween,
        endless,
        online,
        repeatMode,
        jukebox,
        playingOther,
        mix,
      }),
    [
      enabled,
      songsBetween,
      endless,
      online,
      repeatMode,
      jukebox,
      playingOther,
      mix,
    ],
  );
}

export function useQueueStyle(): {
  style: QueueStyle;
  support: QueueStyleSupport;
} {
  const picked = useApp((s) => s.queueStyle);
  const { songLists } = useCapabilities();
  const sonic = useServerExtensionsBase((s) =>
    mayHaveExtension(s, "sonicSimilarity"),
  );
  return useMemo(() => {
    const support = queueStyleSupport({ songLists, sonic });
    return { style: effectiveQueueStyle(picked, support), support };
  }, [picked, songLists, sonic]);
}
