import KeyRound from "lucide-react-native/icons/key-round";
import TriangleAlert from "lucide-react-native/icons/triangle-alert";
import { useTranslation } from "react-i18next";
import { Linking } from "react-native";
import { Uniwind } from "uniwind";
import FadeOutScaleDown from "@/components/FadeOutScaleDown";
import { HStack } from "@/components/ui/hstack";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import {
  NAVIDROME_NATIVE_ONLY,
  type NavidromeNativeOnlyCapability,
} from "@/services/backend/capabilities";
import type { ServerType } from "@/stores/servers";

// Typed on the capability list, so a feature added to NAVIDROME_NATIVE_ONLY
// can't be hidden without the notice saying so.
const LIMIT_KEYS: Record<NavidromeNativeOnlyCapability, string> = {
  smartPlaylists: "auth.login.apiKeyLimits.smartPlaylists",
  mostPlayedTracks: "auth.login.apiKeyLimits.mostPlayedTracks",
  songListSorting: "auth.login.apiKeyLimits.songListSorting",
  albumListOrder: "auth.login.apiKeyLimits.albumListOrder",
  shareTranscoding: "auth.login.apiKeyLimits.shareTranscoding",
  serverScrobbleLinkStatus: "auth.login.apiKeyLimits.serverScrobbleLinkStatus",
  serverLastFmLinkStatus: "auth.login.apiKeyLimits.serverLastFmLinkStatus",
};

/**
 * Stands in for the username field while signing in with an API key: says
 * where the key comes from and, on Navidrome, everything the session gives up.
 * Navidrome checks keys on its Subsonic API only, so whatever Wavio reaches
 * through its native API is hidden for the session (sessionCapabilityOverrides).
 */
export default function ApiKeyNotice({
  serverType,
  helpUrl,
  onCreateKey,
  onUsePassword,
}: {
  serverType: ServerType;
  helpUrl?: string | null;
  onCreateKey?: () => void;
  onUsePassword: () => void;
}) {
  const { t } = useTranslation();
  const [emerald500, amber400] = Uniwind.getCSSVariable([
    "--color-emerald-500",
    "--color-amber-400",
  ]) as string[];
  const isNavidrome = serverType === "navidrome";
  return (
    <VStack className="my-2 rounded-md border border-emerald-500 bg-primary-600 px-6 py-4">
      <HStack className="items-center gap-3">
        <KeyRound size={22} color={emerald500} />
        <Text className="text-white font-bold text-md">
          {t("auth.login.apiKeyTitle")}
        </Text>
      </HStack>
      <Text className="text-primary-100 text-sm mt-2">
        {t("auth.login.apiKeyDescription")}
      </Text>
      <Text className="text-primary-100 text-sm mt-2">
        {isNavidrome
          ? t("auth.login.apiKeyNavidromeHowTo")
          : t("auth.login.apiKeyOpenSubsonicHowTo")}
      </Text>
      {isNavidrome && (
        <VStack className="mt-4">
          <HStack className="items-center gap-2">
            <TriangleAlert size={18} color={amber400} />
            <Text className="text-amber-400 font-bold text-sm">
              {t("auth.login.apiKeyLimitsTitle")}
            </Text>
          </HStack>
          <Text className="text-primary-100 text-sm mt-2">
            {t("auth.login.apiKeyLimitsIntro")}
          </Text>
          <VStack className="mt-2 gap-1">
            {[
              ...NAVIDROME_NATIVE_ONLY.map(
                (capability) => LIMIT_KEYS[capability],
              ),
              "auth.login.apiKeyLimits.libraryGenres",
            ].map((key) => (
              <HStack key={key} className="gap-2">
                <Text className="text-primary-100 text-sm">•</Text>
                <Text className="text-primary-100 text-sm flex-1">
                  {t(key)}
                </Text>
              </HStack>
            ))}
          </VStack>
          <Text className="text-primary-100 text-sm mt-2">
            {t("auth.login.apiKeyPlayerSettings")}
          </Text>
        </VStack>
      )}
      {onCreateKey && (
        <FadeOutScaleDown onPress={onCreateKey} className="mt-3 self-start">
          <Text className="text-emerald-500 text-sm font-bold">
            {t("auth.login.apiKeyCreate")}
          </Text>
        </FadeOutScaleDown>
      )}
      {helpUrl && (
        <FadeOutScaleDown
          onPress={() => Linking.openURL(helpUrl)}
          className="mt-3 self-start"
        >
          <Text className="text-emerald-500 text-sm font-bold">
            {t("auth.login.apiKeyServerHelp")}
          </Text>
        </FadeOutScaleDown>
      )}
      <FadeOutScaleDown onPress={onUsePassword} className="mt-3 self-start">
        <Text className="text-emerald-500 text-sm font-bold">
          {t("auth.login.apiKeyUsePassword")}
        </Text>
      </FadeOutScaleDown>
    </VStack>
  );
}
