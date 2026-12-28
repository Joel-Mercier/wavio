import Turntable from "lucide-react-native/icons/turntable";
import { useTranslation } from "react-i18next";
import { Uniwind } from "uniwind";
import { Box } from "@/components/ui/box";

/**
 * Marks a song the queue style added. Leave `accessible` off inside a pressable
 * row: Android leaves elements with a focus of their own out of the row's label.
 */
export default function MixedInBadge({
  accessible,
  className,
}: {
  accessible?: boolean;
  className?: string;
}) {
  const { t } = useTranslation();
  const [gray300] = Uniwind.getCSSVariable(["--color-gray-300"]) as string[];
  return (
    <Box
      testID="track-mixed-in-badge"
      className={className}
      accessible={accessible}
      accessibilityLabel={t("app.queueStyle.addedLabel")}
    >
      <Turntable size={14} color={gray300} />
    </Box>
  );
}
