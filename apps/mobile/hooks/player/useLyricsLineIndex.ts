import { useEffect, useState } from "react";
import { useAnimatedReaction } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import {
  getPlaybackSnapshot,
  subscribePlaybackProgress,
} from "@/hooks/player/playbackSnapshot";
import { useLyricsClock } from "@/hooks/player/useLyricsClock";
import type { StructuredLyrics } from "@/services/openSubsonic/types";
import { findCurrentLineIndex, isSyncedLyrics } from "@/utils/lyrics";

// The active line, and the line to scroll to (the active one `scrollLeadMs`
// ahead, so the scroll lands as the line starts). Frame-accurate reads the
// UI-thread lyrics clock, so a line switches on the frame its first word fills;
// it costs a frame loop, so it's only worth it while a word fill is on screen.
// Otherwise the ~4 Hz playback reports drive it.
export function useLyricsLineIndex(
  lyrics: StructuredLyrics | null,
  {
    frameAccurate,
    scrollLeadMs = 0,
  }: { frameAccurate: boolean; scrollLeadMs?: number },
) {
  const offsetMs = lyrics?.offset ?? 0;
  const lines = lyrics?.line;
  const synced = isSyncedLyrics(lyrics);
  const clockOn = frameAccurate && synced;
  const position = useLyricsClock(offsetMs, clockOn);
  const [currentIndex, setCurrentIndex] = useState(-1);
  const [scrollIndex, setScrollIndex] = useState(-1);

  useEffect(() => {
    if (!synced || !lines) {
      setCurrentIndex(-1);
      setScrollIndex(-1);
      return;
    }
    if (clockOn) return;
    const update = () => {
      const { currentTime } = getPlaybackSnapshot();
      const positionMs = (currentTime ?? 0) * 1000 + offsetMs;
      setCurrentIndex(findCurrentLineIndex(lines, positionMs));
      setScrollIndex(findCurrentLineIndex(lines, positionMs + scrollLeadMs));
    };
    update();
    return subscribePlaybackProgress(update);
  }, [lines, offsetMs, synced, clockOn, scrollLeadMs]);

  useAnimatedReaction(
    () =>
      clockOn && lines ? findCurrentLineIndex(lines, position.value) : null,
    (next, prev) => {
      if (next !== null && next !== prev) scheduleOnRN(setCurrentIndex, next);
    },
    [clockOn, lines],
  );

  useAnimatedReaction(
    () =>
      clockOn && lines
        ? findCurrentLineIndex(lines, position.value + scrollLeadMs)
        : null,
    (next, prev) => {
      if (next !== null && next !== prev) scheduleOnRN(setScrollIndex, next);
    },
    [clockOn, lines, scrollLeadMs],
  );

  return { currentIndex, scrollIndex, position };
}
