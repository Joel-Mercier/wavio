import AudioLines from "lucide-react-native/icons/audio-lines";
import Type from "lucide-react-native/icons/type";
import { Uniwind } from "uniwind";
import FadeOutScaleDown from "@/components/FadeOutScaleDown";
import { HStack } from "@/components/ui/hstack";
import useApp from "@/stores/app";

const BUTTON_CLASS =
  "w-10 h-10 rounded-full bg-black/40 items-center justify-center";

export default function LyricsQuickActions({
  hasLyrics,
  hasKaraoke,
  onDisplayPress,
}: {
  hasLyrics: boolean;
  hasKaraoke: boolean;
  onDisplayPress: () => void;
}) {
  const [emerald500] = Uniwind.getCSSVariable([
    "--color-emerald-500",
  ]) as string[];
  const karaokeEnabled = useApp((s) => s.karaokeEnabled);
  const setKaraokeEnabled = useApp((s) => s.setKaraokeEnabled);

  return (
    <HStack className="items-center gap-x-2">
      {hasLyrics && (
        <FadeOutScaleDown onPress={onDisplayPress} className={BUTTON_CLASS}>
          <Type size={20} color="white" />
        </FadeOutScaleDown>
      )}
      {hasKaraoke && (
        <FadeOutScaleDown
          onPress={() => setKaraokeEnabled(!karaokeEnabled)}
          className={BUTTON_CLASS}
        >
          <AudioLines size={20} color={karaokeEnabled ? emerald500 : "white"} />
        </FadeOutScaleDown>
      )}
    </HStack>
  );
}
