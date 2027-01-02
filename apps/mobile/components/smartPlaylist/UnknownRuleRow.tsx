import X from "lucide-react-native/icons/x";
import { useTranslation } from "react-i18next";
import { Uniwind } from "uniwind";
import FadeOutScaleDown from "@/components/FadeOutScaleDown";
import { Box } from "@/components/ui/box";
import { HStack } from "@/components/ui/hstack";
import { Text } from "@/components/ui/text";
import {
  describeUnknownRule,
  type FormUnknownRule,
} from "@/utils/smartPlaylist";

interface UnknownRuleRowProps {
  rule: FormUnknownRule;
  onRemove: () => void;
}

export default function UnknownRuleRow({
  rule,
  onRemove,
}: UnknownRuleRowProps) {
  const { t } = useTranslation();
  const [red400] = Uniwind.getCSSVariable(["--color-red-400"]) as string[];
  const { field, operator, value } = describeUnknownRule(rule);
  const fieldLabel =
    field && t(`app.smartPlaylist.fields.${field}`, { defaultValue: field });
  const operatorLabel =
    operator && t(`app.smartPlaylist.operators.${operator}`);

  return (
    <Box className="border border-primary-600 rounded-md p-3 mb-3">
      <HStack className="items-center justify-between mb-3">
        <Text className="text-primary-100 text-xs uppercase">
          {t("app.smartPlaylist.rule")}
        </Text>
        <FadeOutScaleDown onPress={onRemove}>
          <X size={18} color={red400} />
        </FadeOutScaleDown>
      </HStack>
      <Text className="text-white text-md">
        {[fieldLabel, operatorLabel, value].filter(Boolean).join(" ")}
      </Text>
      <Text className="text-primary-100 text-sm mt-2">
        {t("app.smartPlaylist.unknownRuleHint")}
      </Text>
    </Box>
  );
}
