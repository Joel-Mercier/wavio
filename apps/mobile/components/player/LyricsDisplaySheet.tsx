import {
  type BottomSheetModal,
  BottomSheetScrollView,
} from "@gorhom/bottom-sheet";
import Check from "lucide-react-native/icons/check";
import ChevronDown from "lucide-react-native/icons/chevron-down";
import ChevronUp from "lucide-react-native/icons/chevron-up";
import Eye from "lucide-react-native/icons/eye";
import EyeOff from "lucide-react-native/icons/eye-off";
import Minus from "lucide-react-native/icons/minus";
import Plus from "lucide-react-native/icons/plus";
import Type from "lucide-react-native/icons/type";
import type { ReactNode, RefObject } from "react";
import { useTranslation } from "react-i18next";
import { Uniwind } from "uniwind";
import BottomSheetModalComponent from "@/components/CenteredBottomSheetModal";
import FadeOut from "@/components/FadeOut";
import FadeOutScaleDown from "@/components/FadeOutScaleDown";
import { Box } from "@/components/ui/box";
import { Heading } from "@/components/ui/heading";
import { HStack } from "@/components/ui/hstack";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import { useLyricLayerSizes } from "@/hooks/player/useLyricGroups";
import useApp from "@/stores/app";
import {
  LYRICS_TEXT_SIZES,
  type LyricLayerKind,
  type LyricLayers,
  type LyricsTextSize,
  moveLayer,
  normalizeLayerOrder,
  pickTranslation,
  stepTextSize,
} from "@/utils/lyrics";
import { cn } from "@/utils/tailwind";

const ICON_HIT_SLOP = { top: 8, bottom: 8, left: 8, right: 8 };

const SIZE_PREVIEW: Record<LyricsTextSize, string> = {
  sm: "text-sm",
  md: "text-lg",
  lg: "text-xl",
  xl: "text-2xl",
  "2xl": "text-3xl",
};

const LAYER_LABEL: Record<LyricLayerKind, string> = {
  original: "app.player.lyricsLayerOriginal",
  pronunciation: "app.player.pronunciation",
  translation: "app.player.translation",
};

function languageLabel(lang: string, locale?: string | null): string {
  try {
    const dn = new Intl.DisplayNames(locale ? [locale] : undefined, {
      type: "language",
    });
    return dn.of(lang) ?? lang.toUpperCase();
  } catch {
    return lang.toUpperCase();
  }
}

function IconButton({
  onPress,
  disabled,
  label,
  children,
}: {
  onPress: () => void;
  disabled?: boolean;
  label: string;
  children: ReactNode;
}) {
  return (
    <FadeOut
      onPress={onPress}
      disabled={disabled}
      hitSlop={ICON_HIT_SLOP}
      accessibilityLabel={label}
    >
      <Box className={cn(disabled && "opacity-50")}>{children}</Box>
    </FadeOut>
  );
}

export default function LyricsDisplaySheet({
  sheetRef,
  layers,
}: {
  sheetRef: RefObject<BottomSheetModal | null>;
  // The playing track's layers. Without them (from Settings) every layer is
  // offered, since any track may carry it.
  layers?: LyricLayers;
}) {
  const [emerald500, gray200] = Uniwind.getCSSVariable([
    "--color-emerald-500",
    "--color-gray-200",
  ]) as string[];
  const { t } = useTranslation();
  const locale = useApp((s) => s.locale);
  const translationLang = useApp((s) => s.lyricsTranslationLang);
  const setTranslationLang = useApp((s) => s.setLyricsTranslationLang);
  const showTranslation = useApp((s) => s.lyricsShowTranslation);
  const setShowTranslation = useApp((s) => s.setLyricsShowTranslation);
  const showPronunciation = useApp((s) => s.lyricsShowPronunciation);
  const setShowPronunciation = useApp((s) => s.setLyricsShowPronunciation);
  const showOriginal = useApp((s) => s.lyricsShowOriginal);
  const setShowOriginal = useApp((s) => s.setLyricsShowOriginal);
  const order = useApp((s) => s.lyricsLayerOrder);
  const setOrder = useApp((s) => s.setLyricsLayerOrder);
  const setSize = useApp((s) => s.setLyricsLayerSize);
  const lead = useApp((s) => s.lyricsLead);
  const setLead = useApp((s) => s.setLyricsLead);
  const sizes = useLyricLayerSizes();

  const langs = layers?.translations.map((l) => l.lang) ?? [];
  const hasPronunciation = layers ? layers.pronunciations.length > 0 : true;
  const hasTranslation = layers ? langs.length > 0 : true;
  const available = normalizeLayerOrder(order).filter(
    (kind) =>
      kind === "original" ||
      (kind === "pronunciation" && hasPronunciation) ||
      (kind === "translation" && hasTranslation),
  );
  const pronunciationShown = hasPronunciation && showPronunciation;
  // Hiding the original is only allowed while a pronunciation stands in for it.
  const originalShown = showOriginal || !pronunciationShown;
  const shown: Record<LyricLayerKind, boolean> = {
    original: originalShown,
    pronunciation: pronunciationShown,
    translation: showTranslation,
  };
  const pickedLang = pickTranslation(
    layers?.translations ?? [],
    true,
    translationLang,
  )?.lang;
  const canToggle: Record<LyricLayerKind, boolean> = {
    original: pronunciationShown,
    pronunciation: true,
    translation: true,
  };

  const toggle = (kind: LyricLayerKind) => {
    if (kind === "original") setShowOriginal(!originalShown);
    else if (kind === "pronunciation") setShowPronunciation(!showPronunciation);
    else setShowTranslation(!showTranslation);
  };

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
          <HStack className="items-center mb-6">
            <Type size={24} color={gray200} />
            <Heading className="ml-4 text-white font-normal" size="lg">
              {t("app.player.lyricsDisplay")}
            </Heading>
          </HStack>
          {!layers && (
            <Text className="text-primary-100 text-sm -mt-2 mb-6">
              {t("app.player.lyricsDisplayDescription")}
            </Text>
          )}
          <VStack className="gap-y-5 mb-8">
            {available.map((kind, index) => {
              const name = t(LAYER_LABEL[kind]);
              const size = sizes[kind];
              const sizeIndex = LYRICS_TEXT_SIZES.indexOf(size);
              return (
                <HStack key={kind} className="items-center gap-x-4">
                  <IconButton
                    onPress={() => toggle(kind)}
                    disabled={!canToggle[kind]}
                    label={t(
                      shown[kind]
                        ? "app.player.lyricsHideLayer"
                        : "app.player.lyricsShowLayer",
                      { layer: name },
                    )}
                  >
                    {shown[kind] ? (
                      <Eye size={20} color={emerald500} />
                    ) : (
                      <EyeOff size={20} color={gray200} />
                    )}
                  </IconButton>
                  <VStack className="flex-1">
                    <Text
                      className="text-lg"
                      style={{ color: shown[kind] ? "white" : gray200 }}
                      numberOfLines={1}
                    >
                      {name}
                    </Text>
                    {kind === "translation" &&
                      shown.translation &&
                      pickedLang && (
                        <Text className="text-sm text-primary-100">
                          {languageLabel(pickedLang, locale)}
                        </Text>
                      )}
                  </VStack>
                  <IconButton
                    onPress={() => setSize(kind, stepTextSize(size, -1))}
                    disabled={sizeIndex <= 0}
                    label={t("app.player.lyricsSmallerText", { layer: name })}
                  >
                    <Minus size={18} color={gray200} />
                  </IconButton>
                  <Box className="w-10 items-center">
                    <Text
                      className={cn(SIZE_PREVIEW[size], "text-white")}
                      numberOfLines={1}
                    >
                      Aa
                    </Text>
                  </Box>
                  <IconButton
                    onPress={() => setSize(kind, stepTextSize(size, 1))}
                    disabled={sizeIndex >= LYRICS_TEXT_SIZES.length - 1}
                    label={t("app.player.lyricsLargerText", { layer: name })}
                  >
                    <Plus size={18} color={gray200} />
                  </IconButton>
                  <VStack className="gap-y-1">
                    <IconButton
                      onPress={() =>
                        setOrder(moveLayer(order, kind, -1, available))
                      }
                      disabled={index === 0}
                      label={t("app.player.lyricsMoveUp", { layer: name })}
                    >
                      <ChevronUp size={18} color={gray200} />
                    </IconButton>
                    <IconButton
                      onPress={() =>
                        setOrder(moveLayer(order, kind, 1, available))
                      }
                      disabled={index === available.length - 1}
                      label={t("app.player.lyricsMoveDown", { layer: name })}
                    >
                      <ChevronDown size={18} color={gray200} />
                    </IconButton>
                  </VStack>
                </HStack>
              );
            })}
            {pronunciationShown && !originalShown && (
              <Text className="text-sm text-primary-100">
                {t("app.player.lyricsOriginalFallback")}
              </Text>
            )}
          </VStack>
          {pronunciationShown && originalShown && (
            <VStack className="gap-y-6 mb-8">
              <VStack className="gap-y-1">
                <Text className="text-primary-100 text-sm">
                  {t("app.player.lyricsSingAlong")}
                </Text>
                <Text className="text-primary-100 text-xs">
                  {t("app.player.lyricsSingAlongDescription")}
                </Text>
              </VStack>
              {(["original", "pronunciation"] as const).map((kind) => {
                const active = lead === kind;
                return (
                  <FadeOutScaleDown key={kind} onPress={() => setLead(kind)}>
                    <HStack className="items-center justify-between">
                      <Text
                        className="text-lg"
                        style={{ color: active ? emerald500 : gray200 }}
                      >
                        {t(LAYER_LABEL[kind])}
                      </Text>
                      {active && <Check size={20} color={emerald500} />}
                    </HStack>
                  </FadeOutScaleDown>
                );
              })}
            </VStack>
          )}
          {langs.length > 1 && (
            <VStack className="gap-y-6">
              <Text className="text-primary-100 text-sm">
                {t("app.player.lyricsTranslationLanguage")}
              </Text>
              {langs.map((lang) => {
                const active = showTranslation && pickedLang === lang;
                return (
                  <FadeOutScaleDown
                    key={lang}
                    onPress={() => {
                      setTranslationLang(lang);
                      setShowTranslation(true);
                    }}
                  >
                    <HStack className="items-center justify-between">
                      <Text
                        className="text-lg"
                        style={{ color: active ? emerald500 : gray200 }}
                      >
                        {languageLabel(lang, locale)}
                      </Text>
                      {active && <Check size={20} color={emerald500} />}
                    </HStack>
                  </FadeOutScaleDown>
                );
              })}
            </VStack>
          )}
        </Box>
      </BottomSheetScrollView>
    </BottomSheetModalComponent>
  );
}
