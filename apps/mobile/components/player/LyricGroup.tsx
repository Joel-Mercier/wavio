import { useEffect } from "react";
import Animated, {
  type SharedValue,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import FadeOutScaleDown from "@/components/FadeOutScaleDown";
import KaraokeFillLine from "@/components/player/KaraokeFillLine";
import KaraokeLine from "@/components/player/KaraokeLine";
import { Box } from "@/components/ui/box";
import { Text } from "@/components/ui/text";
import {
  LYRIC_FLEX_ALIGN,
  type LyricAlign,
  type LyricLayerKind,
  type LyricRow,
  type LyricsTextSize,
  stepTextSize,
} from "@/utils/lyrics";
import { cn } from "@/utils/tailwind";

export const LYRIC_GROUP_MIN_HEIGHT = 64;

const ALIGN_TEXT: Record<LyricAlign, string> = {
  left: "text-left",
  right: "text-right",
  center: "text-center",
};

const TRANSFORM_ORIGIN: Record<LyricAlign, string> = {
  left: "left center",
  right: "right center",
  center: "center",
};

const SIZE_TEXT: Record<LyricsTextSize, string> = {
  sm: "text-sm",
  md: "text-lg",
  lg: "text-xl",
  xl: "text-2xl",
  "2xl": "text-3xl",
};

const ACTIVE_OPACITY = 1;
const UPCOMING_OPACITY = 0.55;
const PAST_OPACITY = 0.4;
const INACTIVE_SCALE = 0.96;
// Keeps the gap between two lines well above the gap between the layers of
// one line, so a line's layers read as one unit.
const GROUP_PADDING = 12;

function rowClass(
  row: LyricRow,
  size: LyricsTextSize,
  {
    muted,
    plain,
    align,
  }: { muted: boolean; plain: boolean; align: LyricAlign },
) {
  const tone = row.lead
    ? cn(muted ? "text-primary-100" : "text-white", !plain && "font-bold")
    : row.kind === "translation"
      ? "text-white/60"
      : "text-white/80 font-semibold";
  return cn(
    SIZE_TEXT[muted ? stepTextSize(size, -1) : size],
    tone,
    ALIGN_TEXT[align],
  );
}

// Every layer of one lyric line. The active state lives on the group as one
// opacity + scale animation, so all layers light up together; the text itself
// never changes size, so activating a line never rewraps it.
export default function LyricGroup({
  rows,
  sizes,
  isActive,
  isPast,
  onPress,
  karaoke = false,
  fillPosition,
  offsetMs = 0,
  align = "left",
  muted = false,
  plain = false,
}: {
  rows: LyricRow[];
  sizes: Record<LyricLayerKind, LyricsTextSize>;
  isActive: boolean;
  isPast: boolean;
  onPress?: () => void;
  karaoke?: boolean;
  fillPosition?: SharedValue<number>;
  offsetMs?: number;
  align?: LyricAlign;
  muted?: boolean;
  plain?: boolean;
}) {
  const targetOpacity =
    plain || isActive
      ? ACTIVE_OPACITY
      : isPast
        ? PAST_OPACITY
        : UPCOMING_OPACITY;
  const targetScale = plain || isActive ? 1 : INACTIVE_SCALE;
  const opacity = useSharedValue(targetOpacity);
  const scale = useSharedValue(targetScale);

  useEffect(() => {
    opacity.value = withTiming(targetOpacity, { duration: 250 });
    scale.value = withTiming(targetScale, { duration: 250 });
  }, [targetOpacity, targetScale, opacity, scale]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ scale: scale.value }],
  }));

  const content = (
    <Animated.View
      style={[
        // The height floor keeps synced auto-scroll targets predictable; plain
        // lyrics never auto-scroll and would otherwise read as a sparse list.
        plain
          ? { paddingVertical: 6 }
          : {
              minHeight: LYRIC_GROUP_MIN_HEIGHT,
              paddingVertical: GROUP_PADDING,
              justifyContent: "center",
            },
        {
          alignItems: LYRIC_FLEX_ALIGN[align],
          transformOrigin: TRANSFORM_ORIGIN[align],
        },
        animatedStyle,
      ]}
    >
      {rows.map((row, index) => {
        const textClass = rowClass(row, sizes[row.kind], {
          muted,
          plain,
          align,
        });
        const timed =
          isActive && karaoke && row.fill && !!row.cueLine?.cue?.length;
        return (
          <Box
            // biome-ignore lint/suspicious/noArrayIndexKey: rows are a stable ordered list
            key={`${row.kind}-${index}`}
            className={cn(index > 0 && "mt-1")}
            style={{ alignItems: LYRIC_FLEX_ALIGN[align] }}
          >
            {timed && row.cueLine && fillPosition ? (
              <KaraokeFillLine
                cueLine={row.cueLine}
                position={fillPosition}
                align={align}
                textClassName={textClass}
              />
            ) : timed && row.cueLine ? (
              <KaraokeLine
                cueLine={row.cueLine}
                offsetMs={offsetMs}
                textClassName={textClass}
              />
            ) : (
              <Text className={textClass}>{row.value.trim() || " "}</Text>
            )}
          </Box>
        );
      })}
    </Animated.View>
  );

  if (!onPress) return content;
  return <FadeOutScaleDown onPress={onPress}>{content}</FadeOutScaleDown>;
}
