import { LinearGradient } from "expo-linear-gradient";
import { memo } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator } from "react-native";
import { Uniwind } from "uniwind";
import FadeOutScaleDown from "@/components/FadeOutScaleDown";
import PlayingBars from "@/components/PlayingBars";
import ShuffleLibraryIcon from "@/components/ShuffleLibraryIcon";
import { Box } from "@/components/ui/box";
import { Heading } from "@/components/ui/heading";
import { HStack } from "@/components/ui/hstack";
import { ART_GRADIENT_END, ART_GRADIENT_START } from "@/config/gradients";
import { useIsPlaying } from "@/hooks/player";
import {
  shuffleLibrary,
  useShuffleLibraryPending,
} from "@/services/shuffleLibrary";
import useQueue from "@/stores/queue";
import { cn } from "@/utils/tailwind";

function ShuffleLibraryShortcut() {
  const { t } = useTranslation();
  const [emerald500, emerald700, emerald900, white] = Uniwind.getCSSVariable([
    "--color-emerald-500",
    "--color-emerald-700",
    "--color-emerald-900",
    "--color-white",
  ]) as string[];
  const pending = useShuffleLibraryPending();
  const isActive = useQueue(
    (store) =>
      store.currentIndex != null && store.source?.type === "shuffleLibrary",
  );
  const isPlaying = useIsPlaying();

  return (
    <FadeOutScaleDown
      onPress={() => shuffleLibrary()}
      className="w-1/2"
      testID="home-shuffle-library"
    >
      <HStack className="items-center rounded-md bg-primary-500 overflow-hidden">
        <LinearGradient
          colors={[emerald700, emerald900]}
          start={ART_GRADIENT_START}
          end={ART_GRADIENT_END}
          style={{
            width: 56,
            height: 56,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <ShuffleLibraryIcon
            size={34}
            playSize={28}
            color={white}
            badgeBackground={emerald900}
            badgeColor={white}
            badgeSize={19}
          />
        </LinearGradient>
        <Box className="flex-1">
          <Heading
            numberOfLines={2}
            ellipsizeMode="tail"
            size="sm"
            className={cn("text-white font-bold mx-2", {
              "text-emerald-500": isActive,
            })}
          >
            {t("app.home.shuffleLibrary")}
          </Heading>
        </Box>
        {pending ? (
          <Box className="mr-3">
            <ActivityIndicator size="small" color={emerald500} />
          </Box>
        ) : (
          isActive && (
            <Box className="mr-3">
              <PlayingBars playing={isPlaying} />
            </Box>
          )
        )}
      </HStack>
    </FadeOutScaleDown>
  );
}

export default memo(ShuffleLibraryShortcut);
