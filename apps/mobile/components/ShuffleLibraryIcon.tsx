import Play from "lucide-react-native/icons/play";
import Shuffle from "lucide-react-native/icons/shuffle";
import type { ReactNode } from "react";
import { Box } from "@/components/ui/box";

interface ShuffleLibraryIconProps {
  size: number;
  playSize: number;
  color: string;
  badgeBackground: string;
  badgeColor: string;
  background?: string;
  badgeSize?: number;
  children?: ReactNode;
}

// Play is the main glyph so the control reads as an action that starts
// playback; a bare shuffle icon everywhere else is the shuffle on/off toggle.
export default function ShuffleLibraryIcon({
  size,
  playSize,
  color,
  badgeBackground,
  badgeColor,
  background,
  badgeSize = 15,
  children,
}: ShuffleLibraryIconProps) {
  return (
    <Box
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: background,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {children ?? (
        <Play
          size={playSize}
          color={color}
          fill={color}
          style={{ marginLeft: playSize / 8 }}
        />
      )}
      <Box
        style={{
          position: "absolute",
          right: -3,
          bottom: -3,
          width: badgeSize,
          height: badgeSize,
          borderRadius: badgeSize / 2,
          backgroundColor: badgeBackground,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Shuffle
          size={Math.round(badgeSize * 0.6)}
          color={badgeColor}
          strokeWidth={3}
        />
      </Box>
    </Box>
  );
}
