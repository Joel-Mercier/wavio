import type { BottomSheetModal } from "@gorhom/bottom-sheet";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AppState, Linking } from "react-native";
import { Uniwind } from "uniwind";
import FadeOutScaleDown from "@/components/FadeOutScaleDown";
import SearchableSelectSheet from "@/components/SearchableSelectSheet";
import BluetoothDeviceSheet from "@/components/settings/BluetoothDeviceSheet";
import SettingsNotice from "@/components/settings/SettingsNotice";
import {
  SettingsActionRow,
  SettingsSectionTitle,
  SettingsToggleRow,
} from "@/components/settings/SettingsRows";
import SettingsScreenScaffold from "@/components/settings/SettingsScreenScaffold";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import { usePlaylists } from "@/hooks/backend/usePlaylists";
import {
  BluetoothResumeBridge,
  type BondedDevice,
} from "@/services/bluetoothResume/bridge";
import { requestBluetoothResumePermissions } from "@/services/bluetoothResume/permissions";
import { useCurrentAuthScope } from "@/stores/auth";
import { useBluetoothResume } from "@/stores/bluetoothResume";
import useRadioStations, {
  radioFavoritesForScope,
} from "@/stores/radioStations";

export default function BluetoothResumeSection() {
  const { t } = useTranslation();
  const [emerald500] = Uniwind.getCSSVariable([
    "--color-emerald-500",
  ]) as string[];
  const deviceSheetRef = useRef<BottomSheetModal>(null);
  const playlistSheetRef = useRef<BottomSheetModal>(null);
  const radioSheetRef = useRef<BottomSheetModal>(null);
  const [selectedAddress, setSelectedAddress] = useState<string | null>(null);
  const [bonded, setBonded] = useState<BondedDevice[] | null>(() =>
    BluetoothResumeBridge.getBondedDevices(),
  );
  const [batteryExempt, setBatteryExempt] = useState(() =>
    BluetoothResumeBridge.isIgnoringBatteryOptimizations(),
  );

  const config = useBluetoothResume((s) => s.config);
  const reload = useBluetoothResume((s) => s.reload);
  const setEnabled = useBluetoothResume((s) => s.setEnabled);
  const setDeviceEnabled = useBluetoothResume((s) => s.setDeviceEnabled);
  const updateDevice = useBluetoothResume((s) => s.updateDevice);
  const scope = useCurrentAuthScope();
  const favoriteStations = useRadioStations((s) => s.favoriteRadioStations);
  const { data: playlistsData } = usePlaylists({}, { enabled: config.enabled });

  // Both can change in system settings while this screen is backgrounded.
  const refreshSystemState = useCallback(() => {
    setBonded(BluetoothResumeBridge.getBondedDevices());
    setBatteryExempt(BluetoothResumeBridge.isIgnoringBatteryOptimizations());
  }, []);

  useEffect(() => {
    reload();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") refreshSystemState();
    });
    return () => subscription.remove();
  }, [reload, refreshSystemState]);

  const selectedDevice = selectedAddress
    ? config.devices[selectedAddress]
    : undefined;

  const playlistOptions = useMemo(
    () =>
      (playlistsData?.playlists?.playlist ?? []).map((playlist) => ({
        label: playlist.name,
        value: playlist.id,
      })),
    [playlistsData],
  );
  const stations = useMemo(
    () => radioFavoritesForScope(favoriteStations, scope),
    [favoriteStations, scope],
  );
  const stationOptions = useMemo(
    () => stations.map((s) => ({ label: s.name, value: s.id })),
    [stations],
  );

  const handleToggleEnabled = async (value: boolean) => {
    if (!value) {
      setEnabled(false);
      return;
    }
    const granted = await requestBluetoothResumePermissions();
    refreshSystemState();
    if (granted) setEnabled(true);
  };

  const openDevice = (address: string) => {
    setSelectedAddress(address);
    deviceSheetRef.current?.present();
  };

  const devices = bonded ?? [];

  return (
    <SettingsScreenScaffold
      title={t("app.settings.menu.bluetooth.title")}
      overlays={
        <>
          <BluetoothDeviceSheet
            modalRef={deviceSheetRef}
            address={selectedAddress}
            onPickPlaylist={() => playlistSheetRef.current?.present()}
            onPickRadio={() => radioSheetRef.current?.present()}
          />
          <SearchableSelectSheet
            ref={playlistSheetRef}
            title={t("app.settings.bluetoothResume.playlistLabel")}
            options={playlistOptions}
            selectedValue={
              selectedDevice?.action === "playlist"
                ? selectedDevice.target?.id
                : undefined
            }
            onSelect={(id) => {
              const playlist = playlistOptions.find((o) => o.value === id);
              if (selectedAddress && playlist) {
                updateDevice(selectedAddress, {
                  target: { id, label: playlist.label, scope },
                });
              }
              playlistSheetRef.current?.dismiss();
            }}
            emerald={emerald500}
          />
          <SearchableSelectSheet
            ref={radioSheetRef}
            title={t("app.settings.bluetoothResume.radioLabel")}
            options={stationOptions}
            selectedValue={
              selectedDevice?.action === "radio"
                ? selectedDevice.target?.id
                : undefined
            }
            onSelect={(id) => {
              const station = stations.find((s) => s.id === id);
              if (selectedAddress && station) {
                updateDevice(selectedAddress, {
                  target: {
                    id,
                    label: station.name,
                    scope: station.scope,
                    streamUrl: station.streamUrl,
                    homePageUrl: station.homePageUrl,
                    imageUrl: station.imageUrl,
                    source: station.source,
                  },
                });
              }
              radioSheetRef.current?.dismiss();
            }}
            emerald={emerald500}
          />
        </>
      }
    >
      <VStack className="gap-y-4">
        <SettingsToggleRow
          label={t("app.settings.bluetoothResume.enabledLabel")}
          description={t("app.settings.bluetoothResume.enabledDescription")}
          value={config.enabled}
          onToggle={(value) => void handleToggleEnabled(value)}
        />
        {config.enabled && bonded === null && (
          <>
            <SettingsNotice
              message={t("app.settings.bluetoothResume.permissionNotice")}
            />
            <SettingsActionRow
              label={t("app.settings.bluetoothResume.permissionLabel")}
              description={t(
                "app.settings.bluetoothResume.permissionDescription",
              )}
              actionLabel={t("app.settings.bluetoothResume.openAction")}
              layout="wide"
              onPress={() => void Linking.openSettings()}
            />
          </>
        )}
        {config.enabled && !batteryExempt && (
          <SettingsActionRow
            label={t("app.settings.bluetoothResume.batteryLabel")}
            description={t("app.settings.bluetoothResume.batteryDescription")}
            actionLabel={t("app.settings.bluetoothResume.openAction")}
            layout="wide"
            onPress={() =>
              BluetoothResumeBridge.openBatteryOptimizationSettings()
            }
          />
        )}
        {config.enabled && bonded !== null && (
          <>
            <SettingsSectionTitle
              title={t("app.settings.bluetoothResume.devicesTitle")}
            />
            {devices.length === 0 && (
              <Text className="text-primary-100 text-sm">
                {t("app.settings.bluetoothResume.noDevices")}
              </Text>
            )}
            {devices.map(({ address, name }) => {
              const device = config.devices[address];
              const chosen = device?.enabled === true;
              return (
                <SettingsToggleRow
                  key={address}
                  label={name}
                  description={
                    chosen
                      ? t(
                          `app.settings.bluetoothResume.actions.${device.action}`,
                        )
                      : t("app.settings.bluetoothResume.deviceOff")
                  }
                  value={chosen}
                  onToggle={(value) => setDeviceEnabled(address, name, value)}
                >
                  {chosen && (
                    <FadeOutScaleDown onPress={() => openDevice(address)}>
                      <Text className="text-emerald-500 font-bold">
                        {t("app.settings.bluetoothResume.options")}
                      </Text>
                    </FadeOutScaleDown>
                  )}
                </SettingsToggleRow>
              );
            })}
          </>
        )}
      </VStack>
    </SettingsScreenScaffold>
  );
}
