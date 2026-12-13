import Heart from "lucide-react-native/icons/heart";
import { Uniwind } from "uniwind";
import FadeOutScaleDown from "@/components/FadeOutScaleDown";
import {
  type FavoriteTarget,
  useAudiobookFavorite,
} from "@/hooks/audiobooks/useAudiobooks";

export default function AudiobookFavoriteToggle({
  favorite,
  size = 24,
}: {
  favorite: FavoriteTarget;
  size?: number;
}) {
  const [white, emerald] = Uniwind.getCSSVariable([
    "--color-white",
    "--color-emerald-500",
  ]) as string[];
  const { isFavorite, toggle } = useAudiobookFavorite(favorite);
  return (
    <FadeOutScaleDown onPress={toggle}>
      <Heart
        size={size}
        color={isFavorite ? emerald : white}
        fill={isFavorite ? emerald : "transparent"}
      />
    </FadeOutScaleDown>
  );
}
