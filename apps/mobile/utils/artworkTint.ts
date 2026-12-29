import type { ImageColorsResult } from "react-native-image-colors";
import { HEADER_TINT_COLOR } from "@/utils/headerGradient";

// What Palette answers for a swatch the cover doesn't have.
const NO_SWATCH = "#000000";

/** The cover-derived colour behind the player, on the phone and on the watch. */
export function playerTint(colors: ImageColorsResult | null): string {
  if (!colors) return HEADER_TINT_COLOR;
  if (colors.platform === "ios") return colors.primary || HEADER_TINT_COLOR;
  const { muted, darkVibrant } = colors as {
    muted?: string;
    darkVibrant?: string;
  };
  return (muted === NO_SWATCH ? darkVibrant : muted) || HEADER_TINT_COLOR;
}
