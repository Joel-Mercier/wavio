import ShieldAlert from "lucide-react-native/icons/shield-alert";
import { useTranslation } from "react-i18next";
import { Uniwind } from "uniwind";
import FadeOutScaleDown from "@/components/FadeOutScaleDown";
import { HStack } from "@/components/ui/hstack";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";

/**
 * Shown above the password form on a Navidrome server whose login page offers a
 * plugin's single sign-on: people who use it have no password they know of.
 */
export default function PluginLoginNotice({
  labels,
  onUseApiKey,
}: {
  labels: string[];
  onUseApiKey: () => void;
}) {
  const { t } = useTranslation();
  const [amber400] = Uniwind.getCSSVariable(["--color-amber-400"]) as string[];
  return (
    <VStack className="my-2 rounded-md border border-amber-400 bg-primary-600 px-6 py-4">
      <HStack className="items-center gap-3">
        <ShieldAlert size={22} color={amber400} />
        <Text className="text-white font-bold text-md flex-1">
          {t("auth.login.pluginLoginTitle")}
        </Text>
      </HStack>
      <Text className="text-primary-100 text-sm mt-2">
        {t("auth.login.pluginLoginDescription", { buttons: labels.join(", ") })}
      </Text>
      <Text className="text-primary-100 text-sm mt-2">
        {t("auth.login.pluginLoginPassword")}
      </Text>
      <FadeOutScaleDown onPress={onUseApiKey} className="mt-3 self-start">
        <Text className="text-emerald-500 text-sm font-bold">
          {t("auth.login.apiKeyUse")}
        </Text>
      </FadeOutScaleDown>
    </VStack>
  );
}
