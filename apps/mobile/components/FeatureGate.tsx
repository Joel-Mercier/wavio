import { useRouter } from "expo-router";
import type { ComponentType } from "react";
import { useTranslation } from "react-i18next";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import FadeOutScaleDown from "@/components/FadeOutScaleDown";
import { Box } from "@/components/ui/box";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import { useFeatureEnabled } from "@/services/features";
import useApp, { type AppFeature } from "@/stores/app";
import { goBackOrHome } from "@/utils/navigation";

function FeatureDisabled({ feature }: { feature: AppFeature }) {
  const { t } = useTranslation();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const setFeatureEnabled = useApp((store) => store.setFeatureEnabled);

  return (
    <Box
      className="flex-1 items-center justify-center px-6"
      style={{ paddingTop: insets.top }}
    >
      <Text className="text-white text-lg font-bold text-center">
        {t(`app.featureGate.${feature}`)}
      </Text>
      <Text className="text-primary-100 text-center mt-2">
        {t("app.featureGate.description")}
      </Text>
      <VStack className="mt-6 gap-y-3 items-center">
        <FadeOutScaleDown
          onPress={() => setFeatureEnabled(feature, true)}
          className="items-center justify-center py-3 px-8 bg-emerald-500 rounded-full"
        >
          <Text className="text-white font-bold text-lg">
            {t("app.featureGate.turnOn")}
          </Text>
        </FadeOutScaleDown>
        <FadeOutScaleDown
          onPress={() => goBackOrHome(router)}
          className="items-center justify-center py-3 px-8 border border-white rounded-full"
        >
          <Text className="text-white font-bold text-lg">
            {t("app.featureGate.goBack")}
          </Text>
        </FadeOutScaleDown>
      </VStack>
    </Box>
  );
}

// Screens of a feature stay reachable while it is off (the back stack under
// Settings, widget and launcher deep links), so each one renders this instead.
export function withFeatureGate<P extends object>(
  feature: AppFeature,
  Screen: ComponentType<P>,
): ComponentType<P> {
  function FeatureGatedScreen(props: P) {
    const enabled = useFeatureEnabled(feature);
    if (!enabled) return <FeatureDisabled feature={feature} />;
    return <Screen {...props} />;
  }
  return FeatureGatedScreen;
}
