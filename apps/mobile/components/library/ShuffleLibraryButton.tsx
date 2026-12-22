import { ActivityIndicator } from "react-native";
import { Uniwind } from "uniwind";
import FadeOutScaleDown from "@/components/FadeOutScaleDown";
import ShuffleLibraryIcon from "@/components/ShuffleLibraryIcon";
import {
  shuffleLibrary,
  useShuffleLibraryPending,
} from "@/services/shuffleLibrary";

const SIZE = 32;

export default function ShuffleLibraryButton() {
  const [emerald500, primary800] = Uniwind.getCSSVariable([
    "--color-emerald-500",
    "--color-primary-800",
  ]) as string[];
  const pending = useShuffleLibraryPending();

  return (
    <FadeOutScaleDown
      testID="library-shuffle-button"
      onPress={() => shuffleLibrary()}
      disabled={pending}
      disabledOpacity={1}
    >
      <ShuffleLibraryIcon
        size={SIZE}
        playSize={14}
        background={emerald500}
        color={primary800}
        badgeBackground={primary800}
        badgeColor={emerald500}
      >
        {pending ? <ActivityIndicator size="small" color={primary800} /> : null}
      </ShuffleLibraryIcon>
    </FadeOutScaleDown>
  );
}
