import {
  type BottomSheetModal,
  BottomSheetScrollView,
} from "@gorhom/bottom-sheet";
import AudioLines from "lucide-react-native/icons/audio-lines";
import CalendarDays from "lucide-react-native/icons/calendar-days";
import Check from "lucide-react-native/icons/check";
import MicVocal from "lucide-react-native/icons/mic-vocal";
import Route from "lucide-react-native/icons/route";
import Shapes from "lucide-react-native/icons/shapes";
import Turntable from "lucide-react-native/icons/turntable";
import { type ComponentType, type RefObject, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Uniwind } from "uniwind";
import BottomSheetModalComponent from "@/components/CenteredBottomSheetModal";
import FadeOutScaleDown from "@/components/FadeOutScaleDown";
import { SettingsToggleRow } from "@/components/settings/SettingsRows";
import { Badge, BadgeText } from "@/components/ui/badge";
import { Box } from "@/components/ui/box";
import { Heading } from "@/components/ui/heading";
import { HStack } from "@/components/ui/hstack";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import { useQueueStyle, useQueueStyleState } from "@/hooks/useQueueStyle";
import {
  QUEUE_STYLES,
  type QueueStyle,
  SONGS_BETWEEN_OPTIONS,
} from "@/services/queueStyle/styles";
import useApp from "@/stores/app";
import useJukebox from "@/stores/jukebox";
import { cn } from "@/utils/tailwind";

const STYLE_ICONS: Record<
  QueueStyle,
  ComponentType<{ size?: number; color?: string }>
> = {
  similar: AudioLines,
  sameArtist: MicVocal,
  sameDecade: CalendarDays,
  eclectic: Shapes,
  path: Route,
};

let mountedSheetRef: RefObject<BottomSheetModal | null> | null = null;

export function openQueueStyleSheet() {
  mountedSheetRef?.current?.present();
}

function useStatusText(): string {
  const { t } = useTranslation();
  const enabled = useApp((s) => s.queueStyleEnabled);
  const count = useApp((s) => s.queueStyleSongsBetween);
  const { between, atEnd, paused } = useQueueStyleState();
  if (!enabled) return t("app.queueStyle.status.off");
  if (paused) return t(`app.queueStyle.status.${paused}`);
  if (between && atEnd) {
    return t("app.queueStyle.status.betweenAndEnd", { count });
  }
  return between
    ? t("app.queueStyle.status.between", { count })
    : t("app.queueStyle.status.end");
}

export default function QueueStyleSheet() {
  const { t } = useTranslation();
  const [emerald500, gray200] = Uniwind.getCSSVariable([
    "--color-emerald-500",
    "--color-gray-200",
  ]) as string[];
  const sheetRef = useRef<BottomSheetModal>(null);
  const enabled = useApp((s) => s.queueStyleEnabled);
  const setEnabled = useApp((s) => s.setQueueStyleEnabled);
  const pickStyle = useApp((s) => s.pickQueueStyle);
  const songsBetween = useApp((s) => s.queueStyleSongsBetween);
  const setSongsBetween = useApp((s) => s.setQueueStyleSongsBetween);
  const endless = useApp((s) => s.endlessPlaybackEnabled);
  const setEndless = useApp((s) => s.setEndlessPlaybackEnabled);
  const jukebox = useJukebox((s) => s.active);
  const { style: current, support } = useQueueStyle();
  const { active } = useQueueStyleState();
  const statusText = useStatusText();
  const betweenDisabled = !enabled || jukebox;

  useEffect(() => {
    mountedSheetRef = sheetRef;
    return () => {
      mountedSheetRef = null;
    };
  }, []);

  return (
    <BottomSheetModalComponent
      ref={sheetRef}
      enableHalfExpand={false}
      backgroundStyle={{ backgroundColor: "rgb(41, 41, 41)" }}
      handleIndicatorStyle={{ backgroundColor: "#b3b3b3" }}
    >
      <BottomSheetScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ alignItems: "center" }}
      >
        <Box className="p-6 w-full mb-12">
          <HStack className="items-center mb-2">
            <Turntable size={24} color={active ? emerald500 : gray200} />
            <Heading
              className="ml-4 text-white font-normal"
              size="lg"
              numberOfLines={1}
            >
              {t("app.queueStyle.title")}
            </Heading>
          </HStack>
          <SettingsToggleRow
            label={t("app.queueStyle.toggleLabel")}
            description={statusText}
            value={enabled}
            onToggle={setEnabled}
          />
          <VStack className="gap-y-6 mt-4">
            {QUEUE_STYLES.map((style) => {
              const Icon = STYLE_ICONS[style];
              const selected = enabled && style === current;
              const available = support[style];
              return (
                <FadeOutScaleDown
                  key={style}
                  testID={`queue-style-${style}`}
                  onPress={() => pickStyle(style)}
                  disabled={!available}
                  disabledOpacity={0.5}
                  accessibilityRole="radio"
                  accessibilityState={{
                    checked: selected,
                    disabled: !available,
                  }}
                >
                  <HStack className="items-center">
                    <Icon size={24} color={selected ? emerald500 : gray200} />
                    <VStack className="ml-4 flex-1">
                      <Text
                        className={cn(
                          "text-lg",
                          selected ? "text-emerald-500" : "text-gray-200",
                        )}
                      >
                        {t(`app.queueStyle.styles.${style}.label`)}
                      </Text>
                      <Text className="text-primary-100 text-sm">
                        {available
                          ? t(`app.queueStyle.styles.${style}.description`)
                          : t(`app.queueStyle.styles.${style}.unavailable`)}
                      </Text>
                    </VStack>
                    {selected && <Check size={24} color={emerald500} />}
                  </HStack>
                </FadeOutScaleDown>
              );
            })}
          </VStack>
          <Heading className="text-white mt-8" size="md">
            {t("app.queueStyle.whereTitle")}
          </Heading>
          <VStack
            className={cn("gap-y-3 py-4", betweenDisabled && "opacity-50")}
          >
            <VStack className="gap-y-2">
              <Heading className="text-white font-normal" size="md">
                {t("app.queueStyle.betweenLabel")}
              </Heading>
              <Text className="text-primary-100 text-sm">
                {jukebox
                  ? t("app.queueStyle.betweenJukebox")
                  : t("app.queueStyle.betweenDescription")}
              </Text>
            </VStack>
            <HStack className="flex-wrap gap-2">
              {SONGS_BETWEEN_OPTIONS.map((count) => {
                const selected = !betweenDisabled && count === songsBetween;
                return (
                  <FadeOutScaleDown
                    key={count}
                    testID={`queue-style-between-${count}`}
                    onPress={() => setSongsBetween(count)}
                    disabled={betweenDisabled}
                    disabledOpacity={1}
                    accessibilityRole="radio"
                    accessibilityState={{
                      checked: selected,
                      disabled: betweenDisabled,
                    }}
                  >
                    <Badge
                      className={cn("rounded-full bg-primary-500 px-4 py-1", {
                        "bg-emerald-500": selected,
                      })}
                    >
                      <BadgeText className="normal-case text-md text-white">
                        {count === 0
                          ? t("app.queueStyle.betweenOff")
                          : String(count)}
                      </BadgeText>
                    </Badge>
                  </FadeOutScaleDown>
                );
              })}
            </HStack>
          </VStack>
          <SettingsToggleRow
            label={t("app.queueStyle.endLabel")}
            description={t("app.queueStyle.endDescription")}
            value={endless}
            onToggle={setEndless}
          />
        </Box>
      </BottomSheetScrollView>
    </BottomSheetModalComponent>
  );
}

/** What a screen reader says for a button that opens the sheet. */
export function useQueueStyleButtonLabel(): string {
  const { t } = useTranslation();
  const enabled = useApp((s) => s.queueStyleEnabled);
  const { style } = useQueueStyle();
  const { active } = useQueueStyleState();
  if (!enabled) return t("app.queueStyle.buttonOff");
  return t(
    active ? "app.queueStyle.buttonActive" : "app.queueStyle.buttonPaused",
    { style: t(`app.queueStyle.styles.${style}.label`) },
  );
}
