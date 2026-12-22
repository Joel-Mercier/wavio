import { LinearGradient } from "expo-linear-gradient";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, type ScrollViewInstance } from "react-native";
import LyricGroup, {
  LYRIC_GROUP_MIN_HEIGHT,
} from "@/components/player/LyricGroup";
import { Box } from "@/components/ui/box";
import { MaskedView } from "@/components/ui/masked-view";
import { Spinner } from "@/components/ui/spinner";
import { Text } from "@/components/ui/text";
import {
  useLyricGroups,
  useLyricLayerSizes,
} from "@/hooks/player/useLyricGroups";
import { useLyricsLineIndex } from "@/hooks/player/useLyricsLineIndex";
import type { StructuredLyrics } from "@/services/openSubsonic/types";
import { seekTo } from "@/services/player";
import useApp from "@/stores/app";
import {
  agentAlign,
  getAgentForLine,
  isSyncedLyrics,
  type LyricLayers,
} from "@/utils/lyrics";

const MANUAL_SCROLL_GRACE_MS = 4000;
// The active line sits in the upper part of the view, leaving the lines to come
// in sight.
const ACTIVE_LINE_ANCHOR = 0.3;
// About one native scroll animation, so the next line lands as it starts.
const SCROLL_LEAD_MS = 250;

export default function LyricsBody({
  lyrics,
  layers,
  isLoading = false,
  visible = true,
}: {
  lyrics: StructuredLyrics | null;
  layers: LyricLayers;
  // Holds back the "no lyrics" message while a fetch is still in flight, so a
  // track change doesn't flash it before the new sheet arrives.
  isLoading?: boolean;
  // The player keeps its inline lyrics mounted while the cover is shown; the
  // lyrics clock's frame loop must not run behind it.
  visible?: boolean;
}) {
  const { t } = useTranslation();
  const scrollRef = useRef<ScrollViewInstance>(null);
  const [containerHeight, setContainerHeight] = useState(0);
  const userScrollingUntilRef = useRef(0);
  const lineLayoutsRef = useRef<{ y: number; height: number }[]>([]);
  const offsetMs = lyrics?.offset ?? 0;
  const synced = isSyncedLyrics(lyrics);
  const karaokeEnabled = useApp((s) => s.karaokeEnabled);
  const karaokeWordFill = useApp((s) => s.karaokeWordFill);
  const groups = useLyricGroups(lyrics, layers);
  const sizes = useLyricLayerSizes();
  const fillEnabled =
    karaokeEnabled &&
    karaokeWordFill &&
    visible &&
    groups.some((rows) => rows.some((row) => row.fill));
  const { currentIndex, scrollIndex, position } = useLyricsLineIndex(lyrics, {
    frameAccurate: fillEnabled,
    scrollLeadMs: SCROLL_LEAD_MS,
  });

  // biome-ignore lint/correctness/useExhaustiveDependencies: lyrics is the trigger: new lyrics invalidate the measured line layouts
  useEffect(() => {
    lineLayoutsRef.current = [];
  }, [lyrics]);

  useEffect(() => {
    if (scrollIndex < 0) return;
    if (!containerHeight) return;
    if (Date.now() < userScrollingUntilRef.current) return;
    const anchor = containerHeight * ACTIVE_LINE_ANCHOR;
    const layout = lineLayoutsRef.current[scrollIndex];
    const top = layout ? layout.y : scrollIndex * LYRIC_GROUP_MIN_HEIGHT;
    scrollRef.current?.scrollTo({
      y: Math.max(0, top - anchor),
      animated: true,
    });
  }, [scrollIndex, containerHeight]);

  return (
    <Box
      className="flex-1"
      onLayout={(e) => setContainerHeight(e.nativeEvent.layout.height)}
    >
      <MaskedView
        style={{ flex: 1 }}
        maskElement={
          <LinearGradient
            colors={["transparent", "#000", "#000", "transparent"]}
            locations={[0, 0.06, 0.94, 1]}
            start={{ x: 0, y: 0 }}
            end={{ x: 0, y: 1 }}
            style={{ flex: 1 }}
          />
        }
      >
        <ScrollView
          ref={scrollRef}
          showsVerticalScrollIndicator={false}
          nestedScrollEnabled
          onScrollBeginDrag={() => {
            userScrollingUntilRef.current = Date.now() + MANUAL_SCROLL_GRACE_MS;
          }}
          contentContainerStyle={{
            paddingTop: 32,
            // Lets the last lines scroll up to the anchor too.
            paddingBottom: synced
              ? Math.max(32, containerHeight * (1 - ACTIVE_LINE_ANCHOR))
              : 32,
            paddingHorizontal: 24,
          }}
        >
          {lyrics?.line.map((line, index) => {
            const { start } = line;
            const agent = getAgentForLine(lyrics, index);
            const isActive = index === currentIndex;
            return (
              <Box
                // biome-ignore lint/suspicious/noArrayIndexKey: lyric lines repeat and line layouts are tracked by index
                key={`${index}-${start ?? 0}`}
                onLayout={(e) => {
                  lineLayoutsRef.current[index] = {
                    y: e.nativeEvent.layout.y,
                    height: e.nativeEvent.layout.height,
                  };
                }}
              >
                <LyricGroup
                  rows={groups[index] ?? []}
                  sizes={sizes}
                  isActive={isActive}
                  isPast={index < currentIndex}
                  align={agentAlign(agent?.role)}
                  muted={agent?.role === "bg" || agent?.role === "group"}
                  plain={!synced}
                  karaoke={karaokeEnabled}
                  fillPosition={isActive && fillEnabled ? position : undefined}
                  offsetMs={offsetMs}
                  onPress={
                    synced && start != null
                      ? () => seekTo(Math.max(0, (start - offsetMs) / 1000))
                      : undefined
                  }
                />
              </Box>
            );
          })}
          {!lyrics &&
            (isLoading ? (
              <Box className="flex-1 items-center justify-center pt-12">
                <Spinner color="white" />
              </Box>
            ) : (
              <Box className="flex-1 items-center justify-center pt-12">
                <Text className="text-white text-center text-lg">
                  {t("app.player.lyricsUnavailable")}
                </Text>
              </Box>
            ))}
        </ScrollView>
      </MaskedView>
    </Box>
  );
}
