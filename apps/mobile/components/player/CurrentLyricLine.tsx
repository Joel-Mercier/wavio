import { useEffect, useRef } from "react";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import FadeOut from "@/components/FadeOut";
import KaraokeFillLine from "@/components/player/KaraokeFillLine";
import KaraokeLine from "@/components/player/KaraokeLine";
import { Box } from "@/components/ui/box";
import { useLyricGroups } from "@/hooks/player/useLyricGroups";
import { useLyricsLineIndex } from "@/hooks/player/useLyricsLineIndex";
import type { StructuredLyrics } from "@/services/openSubsonic/types";
import useApp from "@/stores/app";
import type { LyricLayers } from "@/utils/lyrics";

const HIT_SLOP = { top: 12, bottom: 12, left: 16, right: 16 };

// One layer of the active line, as the slot has room for one: the one carrying
// the word highlight, else the lead.
export default function CurrentLyricLine({
  lyrics,
  layers,
  onPress,
  visible = true,
}: {
  lyrics: StructuredLyrics | null;
  layers: LyricLayers;
  onPress?: () => void;
  // Stays mounted under screens pushed over the player; the word-fill frame
  // loop must not run behind them.
  visible?: boolean;
}) {
  const karaokeEnabled = useApp((s) => s.karaokeEnabled);
  const karaokeWordFill = useApp((s) => s.karaokeWordFill);
  const groups = useLyricGroups(lyrics, layers);
  const fillWanted =
    karaokeEnabled &&
    karaokeWordFill &&
    groups.some((lineRows) => lineRows.some((row) => row.fill));
  // Without a fill to keep in step, the ~4 Hz reports are precise enough and
  // the frame loop stays off.
  const { currentIndex, position } = useLyricsLineIndex(lyrics, {
    frameAccurate: visible && fillWanted,
  });

  const opacity = useSharedValue(0);
  const translateY = useSharedValue(8);
  const lastIndexRef = useRef<number>(-2);

  useEffect(() => {
    if (currentIndex === lastIndexRef.current) return;
    lastIndexRef.current = currentIndex;
    opacity.value = 0;
    translateY.value = 8;
    opacity.value = withTiming(1, { duration: 250 });
    translateY.value = withTiming(0, { duration: 250 });
  }, [currentIndex, opacity, translateY]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateY: translateY.value }],
  }));

  const rows = groups[currentIndex];
  const shownRow =
    (karaokeEnabled ? rows?.find((row) => row.fill) : undefined) ??
    rows?.find((row) => row.lead);
  const cueLine =
    karaokeEnabled && shownRow?.fill ? shownRow.cueLine : undefined;
  const fillEnabled = fillWanted && visible && !!cueLine?.cue?.length;

  // Always reserve the slot's height so the surrounding layout doesn't shift
  // when there's no active line yet, during instrumental pauses (empty line
  // value), or for tracks without lyrics at all. Only the text fades in/out.
  const value = shownRow?.value.trim();

  if (!value) {
    return <Box className="px-6 h-12 items-center justify-center" />;
  }

  const line =
    cueLine?.cue?.length && fillEnabled ? (
      // A wrapping row can't ellipsize, so the slot clips past its two lines.
      <Animated.View style={animatedStyle} className="max-h-12 overflow-hidden">
        <KaraokeFillLine
          cueLine={cueLine}
          position={position}
          align="center"
          textClassName="text-white text-center font-bold text-base"
        />
      </Animated.View>
    ) : cueLine?.cue?.length ? (
      <Animated.View style={animatedStyle}>
        <KaraokeLine
          cueLine={cueLine}
          offsetMs={lyrics?.offset ?? 0}
          numberOfLines={2}
          textClassName="text-white text-center font-bold text-base"
        />
      </Animated.View>
    ) : (
      <Animated.Text
        numberOfLines={2}
        style={animatedStyle}
        className="text-white text-center font-bold text-base"
      >
        {value}
      </Animated.Text>
    );

  return (
    <Box className="px-6 h-12 items-center justify-center">
      {onPress ? (
        <FadeOut onPress={onPress} hitSlop={HIT_SLOP}>
          {line}
        </FadeOut>
      ) : (
        line
      )}
    </Box>
  );
}
