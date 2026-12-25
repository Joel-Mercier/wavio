import {
  type BottomSheetModal,
  BottomSheetScrollView,
} from "@gorhom/bottom-sheet";
import Check from "lucide-react-native/icons/check";
import type { RefObject } from "react";
import { useTranslation } from "react-i18next";
import { Uniwind } from "uniwind";
import CenteredBottomSheetModal from "@/components/CenteredBottomSheetModal";
import FadeOutScaleDown from "@/components/FadeOutScaleDown";
import {
  SettingsActionRow,
  SettingsSectionTitle,
  SettingsSelectRow,
  SettingsStepperRow,
  SettingsToggleRow,
} from "@/components/settings/SettingsRows";
import { Box } from "@/components/ui/box";
import { Heading } from "@/components/ui/heading";
import { HStack } from "@/components/ui/hstack";
import { Text } from "@/components/ui/text";
import { VStack } from "@/components/ui/vstack";
import { BluetoothResumeBridge } from "@/services/bluetoothResume/bridge";
import {
  type BluetoothResumeAction,
  useBluetoothResume,
} from "@/stores/bluetoothResume";

const ACTIONS: BluetoothResumeAction[] = [
  "queue",
  "random",
  "playlist",
  "radio",
];
const DELAY_STEP_SEC = 5;
const MAX_DELAY_SEC = 30;
// null leaves the volume as the device restores it.
const VOLUME_STEPS: (number | null)[] = [
  null,
  0,
  10,
  20,
  30,
  40,
  50,
  60,
  70,
  80,
  90,
  100,
];

export default function BluetoothDeviceSheet({
  modalRef,
  address,
  onPickPlaylist,
  onPickRadio,
}: {
  modalRef: RefObject<BottomSheetModal | null>;
  address: string | null;
  onPickPlaylist: () => void;
  onPickRadio: () => void;
}) {
  const { t } = useTranslation();
  const [emerald500] = Uniwind.getCSSVariable([
    "--color-emerald-500",
  ]) as string[];
  const device = useBluetoothResume((s) =>
    address ? s.config.devices[address] : undefined,
  );
  const updateDevice = useBluetoothResume((s) => s.updateDevice);

  const volumeIndex = VOLUME_STEPS.indexOf(device?.volumePct ?? null);

  return (
    <CenteredBottomSheetModal
      ref={modalRef}
      enableHalfExpand={false}
      backgroundStyle={{
        backgroundColor: "rgb(41, 41, 41)",
      }}
      handleIndicatorStyle={{
        backgroundColor: "#b3b3b3",
      }}
    >
      <BottomSheetScrollView showsVerticalScrollIndicator={false}>
        {address && device && (
          <Box className="p-6 w-full mb-12">
            <Heading className="text-white font-bold" size="md">
              {device.name}
            </Heading>
            <SettingsSectionTitle
              title={t("app.settings.bluetoothResume.actionTitle")}
            />
            <VStack className="mt-6 gap-y-6">
              {ACTIONS.map((action) => (
                <FadeOutScaleDown
                  key={action}
                  onPress={() =>
                    updateDevice(address, {
                      action,
                      target: action === device.action ? device.target : null,
                    })
                  }
                >
                  <HStack className="items-center justify-between gap-x-4">
                    <VStack className="flex-1 gap-y-1">
                      <Text className="text-lg text-gray-200">
                        {t(`app.settings.bluetoothResume.actions.${action}`)}
                      </Text>
                      <Text className="text-primary-100 text-sm">
                        {t(
                          `app.settings.bluetoothResume.actionDescriptions.${action}`,
                        )}
                      </Text>
                    </VStack>
                    {device.action === action && (
                      <Check size={24} color={emerald500} />
                    )}
                  </HStack>
                </FadeOutScaleDown>
              ))}
            </VStack>
            <VStack className="mt-4">
              {device.action === "playlist" && (
                <SettingsSelectRow
                  label={t("app.settings.bluetoothResume.playlistLabel")}
                  description={t(
                    "app.settings.bluetoothResume.playlistDescription",
                  )}
                  badgeText={
                    device.target?.label ??
                    t("app.settings.bluetoothResume.chooseTarget")
                  }
                  onPress={onPickPlaylist}
                />
              )}
              {device.action === "radio" && (
                <SettingsSelectRow
                  label={t("app.settings.bluetoothResume.radioLabel")}
                  description={t(
                    "app.settings.bluetoothResume.radioDescription",
                  )}
                  badgeText={
                    device.target?.label ??
                    t("app.settings.bluetoothResume.chooseTarget")
                  }
                  onPress={onPickRadio}
                />
              )}
              <SettingsStepperRow
                label={t("app.settings.bluetoothResume.delayLabel")}
                description={t("app.settings.bluetoothResume.delayDescription")}
                valueText={t("app.settings.bluetoothResume.delayValue", {
                  count: device.delaySec,
                })}
                valueClassName="w-12"
                decrementDisabled={device.delaySec <= 0}
                incrementDisabled={device.delaySec >= MAX_DELAY_SEC}
                onDecrement={() =>
                  updateDevice(address, {
                    delaySec: Math.max(0, device.delaySec - DELAY_STEP_SEC),
                  })
                }
                onIncrement={() =>
                  updateDevice(address, {
                    delaySec: Math.min(
                      MAX_DELAY_SEC,
                      device.delaySec + DELAY_STEP_SEC,
                    ),
                  })
                }
              />
              <SettingsStepperRow
                label={t("app.settings.bluetoothResume.volumeLabel")}
                description={t(
                  "app.settings.bluetoothResume.volumeDescription",
                )}
                valueText={
                  device.volumePct == null
                    ? t("app.settings.bluetoothResume.volumeUnchanged")
                    : t("app.settings.bluetoothResume.volumeValue", {
                        percent: device.volumePct,
                      })
                }
                valueClassName="w-20"
                decrementDisabled={volumeIndex <= 0}
                incrementDisabled={volumeIndex >= VOLUME_STEPS.length - 1}
                onDecrement={() =>
                  updateDevice(address, {
                    volumePct: VOLUME_STEPS[Math.max(0, volumeIndex - 1)],
                  })
                }
                onIncrement={() =>
                  updateDevice(address, {
                    volumePct:
                      VOLUME_STEPS[
                        Math.min(VOLUME_STEPS.length - 1, volumeIndex + 1)
                      ],
                  })
                }
              />
              <SettingsToggleRow
                label={t("app.settings.bluetoothResume.insistLabel")}
                description={t(
                  "app.settings.bluetoothResume.insistDescription",
                )}
                value={device.insist}
                onToggle={(insist) => updateDevice(address, { insist })}
              />
              <SettingsActionRow
                label={t("app.settings.bluetoothResume.testLabel")}
                description={t("app.settings.bluetoothResume.testDescription")}
                actionLabel={t("app.settings.bluetoothResume.testAction")}
                layout="wide"
                onPress={() => BluetoothResumeBridge.testNow(address)}
              />
            </VStack>
          </Box>
        )}
      </BottomSheetScrollView>
    </CenteredBottomSheetModal>
  );
}
