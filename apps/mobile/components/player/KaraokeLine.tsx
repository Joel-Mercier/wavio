import { useEffect, useMemo, useState } from "react";
import { Uniwind } from "uniwind";
import { Text } from "@/components/ui/text";
import {
  getPlaybackSnapshot,
  subscribePlaybackProgress,
} from "@/hooks/player/playbackSnapshot";
import type { CueLine } from "@/services/openSubsonic/types";
import {
  cueSpacing,
  findCurrentCueIndex,
  KARAOKE_UPCOMING_COLOR,
} from "@/utils/lyrics";

export default function KaraokeLine({
  cueLine,
  offsetMs = 0,
  textClassName,
  numberOfLines,
}: {
  cueLine: CueLine;
  offsetMs?: number;
  textClassName?: string;
  numberOfLines?: number;
}) {
  const [emerald500, white] = Uniwind.getCSSVariable([
    "--color-emerald-500",
    "--color-white",
  ]) as string[];
  const cues = cueLine.cue ?? [];
  const spacing = useMemo(() => cueSpacing(cueLine), [cueLine]);
  const [activeIndex, setActiveIndex] = useState(-1);

  useEffect(() => {
    const update = () => {
      const { currentTime } = getPlaybackSnapshot();
      const positionMs = (currentTime ?? 0) * 1000 + offsetMs;
      const next = findCurrentCueIndex(cues, positionMs);
      setActiveIndex((prev) => (prev === next ? prev : next));
    };
    update();
    return subscribePlaybackProgress(update);
  }, [cues, offsetMs]);

  return (
    <Text className={textClassName} numberOfLines={numberOfLines}>
      {cues.map((cue, index) => {
        const color =
          index < activeIndex
            ? white
            : index === activeIndex
              ? emerald500
              : KARAOKE_UPCOMING_COLOR;
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: cues are a stable ordered list
          <Text key={index} className={textClassName} style={{ color }}>
            {cue.value.trim()}
            {spacing[index] ? " " : ""}
          </Text>
        );
      })}
    </Text>
  );
}
