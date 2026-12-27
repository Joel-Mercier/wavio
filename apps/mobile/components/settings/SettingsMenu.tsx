import type { Href } from "expo-router";
import Archive from "lucide-react-native/icons/archive";
import AudioLines from "lucide-react-native/icons/audio-lines";
import Bluetooth from "lucide-react-native/icons/bluetooth";
import Car from "lucide-react-native/icons/car";
import CloudDownload from "lucide-react-native/icons/cloud-download";
import Download from "lucide-react-native/icons/download";
import HardDrive from "lucide-react-native/icons/hard-drive";
import Library from "lucide-react-native/icons/library";
import LifeBuoy from "lucide-react-native/icons/life-buoy";
import Podcast from "lucide-react-native/icons/mic-signal";
import Palette from "lucide-react-native/icons/palette";
import Radio from "lucide-react-native/icons/radio";
import RefreshCw from "lucide-react-native/icons/refresh-cw";
import ShieldCheck from "lucide-react-native/icons/shield-check";
import Workflow from "lucide-react-native/icons/workflow";
import type { ComponentType } from "react";
import { useTranslation } from "react-i18next";
import { Platform } from "react-native";
import { Uniwind } from "uniwind";
import SettingsLinkRow from "@/components/settings/SettingsLinkRow";
import SettingsScreenScaffold from "@/components/settings/SettingsScreenScaffold";
import { VStack } from "@/components/ui/vstack";
import { useCapabilities } from "@/hooks/useCapabilities";
import type { BackendCapabilities } from "@/services/backend/capabilities";
import { filesAreOnDeviceType } from "@/services/backend/serverTraits";
import { useEnabledFeatures } from "@/services/features";
import type { AppFeature } from "@/stores/app";
import { useAuthBase } from "@/stores/auth";

type IconProps = { size?: number; color?: string };

const MENU_ENTRIES: {
  key: string;
  icon: ComponentType<IconProps>;
  // Hidden when the library's files already sit on this device, so there is
  // nothing to download.
  hideWhenFilesOnDevice?: boolean;
  // Hidden unless the active backend advertises this capability, so a section
  // never opens onto features the server can't honour.
  requiresCapability?: keyof BackendCapabilities;
  requiresFeature?: AppFeature;
  androidOnly?: boolean;
}[] = [
  { key: "playback", icon: AudioLines },
  { key: "androidAuto", icon: Car, androidOnly: true },
  { key: "library", icon: Library },
  { key: "downloads", icon: Download, hideWhenFilesOnDevice: true },
  { key: "appearance", icon: Palette },
  { key: "bluetooth", icon: Bluetooth, androidOnly: true },
  { key: "podcasts", icon: Podcast, requiresFeature: "podcasts" },
  { key: "radio", icon: Radio, requiresFeature: "internetRadio" },
  { key: "storage", icon: HardDrive },
  { key: "downloaders", icon: CloudDownload, hideWhenFilesOnDevice: true },
  // Always offered: the section gates MusicBrainz and AudioMuse-AI per backend,
  // but ListenBrainz and Last.fm are submitted by the app itself, so every
  // backend has at least those two.
  { key: "integrations", icon: Workflow },
  { key: "backup", icon: Archive },
  { key: "security", icon: ShieldCheck },
  { key: "updates", icon: RefreshCw },
  { key: "support", icon: LifeBuoy },
];

export default function SettingsMenu() {
  const { t } = useTranslation();
  const [white] = Uniwind.getCSSVariable(["--color-white"]) as string[];
  // A library whose files are already on this device reads straight off the
  // filesystem: offline downloads don't apply, so those entries are hidden.
  const filesOnDevice = useAuthBase((store) =>
    filesAreOnDeviceType(store.serverType),
  );
  const capabilities = useCapabilities();
  const enabledFeatures = useEnabledFeatures();

  return (
    <SettingsScreenScaffold title={t("app.settings.title")}>
      <VStack>
        {MENU_ENTRIES.filter(
          (entry) =>
            !(entry.hideWhenFilesOnDevice && filesOnDevice) &&
            !(entry.androidOnly && Platform.OS !== "android") &&
            (!entry.requiresCapability ||
              capabilities[entry.requiresCapability]) &&
            (!entry.requiresFeature || enabledFeatures[entry.requiresFeature]),
        ).map((entry) => {
          const Icon = entry.icon;
          return (
            <SettingsLinkRow
              key={entry.key}
              icon={<Icon size={24} color={white} />}
              title={t(`app.settings.menu.${entry.key}.title`)}
              description={t(`app.settings.menu.${entry.key}.description`)}
              href={`/settings/${entry.key}` as Href}
            />
          );
        })}
      </VStack>
    </SettingsScreenScaffold>
  );
}
