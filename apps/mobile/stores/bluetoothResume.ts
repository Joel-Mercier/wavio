import { create } from "zustand";
import i18n from "@/config/i18n";
import { BluetoothResumeBridge } from "@/services/bluetoothResume/bridge";
import type { RadioStationSource } from "@/stores/radioStations";
import createSelectors from "@/utils/createSelectors";

// Bluetooth auto-play settings. The native side (modules/car-auto) owns the
// stored copy, because a connection broadcast usually arrives before any JS is
// running; this store only mirrors it for the settings screen and writes back
// through the bridge.
//
// Deliberately device-wide rather than scoped per server: a paired car or
// headset is a physical device. The one piece of server data, a playlist or
// server radio station to play, carries the scope it belongs to and is ignored
// on any other server.

export type BluetoothResumeAction = "queue" | "random" | "playlist" | "radio";

export type BluetoothResumeTarget = {
  id: string;
  label: string;
  scope?: string;
  streamUrl?: string;
  homePageUrl?: string;
  imageUrl?: string;
  source?: RadioStationSource;
};

export type BluetoothResumeDevice = {
  name: string;
  enabled: boolean;
  action: BluetoothResumeAction;
  target: BluetoothResumeTarget | null;
  delaySec: number;
  volumePct: number | null;
  insist: boolean;
};

export type BluetoothResumeConfig = {
  enabled: boolean;
  devices: Record<string, BluetoothResumeDevice>;
};

export const DEFAULT_DEVICE: Omit<BluetoothResumeDevice, "name"> = {
  enabled: true,
  action: "queue",
  target: null,
  delaySec: 0,
  volumePct: null,
  insist: false,
};

const EMPTY_CONFIG: BluetoothResumeConfig = { enabled: false, devices: {} };

export function readBluetoothResumeConfig(): BluetoothResumeConfig {
  const json = BluetoothResumeBridge.getConfig();
  if (!json) return EMPTY_CONFIG;
  try {
    const parsed = JSON.parse(json) as Partial<BluetoothResumeConfig>;
    const devices: Record<string, BluetoothResumeDevice> = {};
    for (const [address, device] of Object.entries(parsed.devices ?? {})) {
      devices[address] = { ...DEFAULT_DEVICE, ...device };
    }
    return { enabled: parsed.enabled === true, devices };
  } catch {
    return EMPTY_CONFIG;
  }
}

// The resume notification is posted natively, before JS is up, so its copy is
// stored alongside the settings in the app's current language.
function notificationLabels() {
  return {
    channel: i18n.t("app.settings.bluetoothResume.notification.channel"),
    resumingTitle: i18n.t(
      "app.settings.bluetoothResume.notification.resumingTitle",
    ),
    connectedTo: i18n.t(
      "app.settings.bluetoothResume.notification.connectedTo",
      { name: "%s" },
    ),
    waitingForCall: i18n.t(
      "app.settings.bluetoothResume.notification.waitingForCall",
    ),
    promptChannel: i18n.t(
      "app.settings.bluetoothResume.notification.promptChannel",
    ),
    promptTitle: i18n.t(
      "app.settings.bluetoothResume.notification.promptTitle",
      { name: "%s" },
    ),
    promptText: i18n.t("app.settings.bluetoothResume.notification.promptText"),
  };
}

export function writeBluetoothResumeConfig(config: BluetoothResumeConfig) {
  BluetoothResumeBridge.setConfig(
    JSON.stringify({ ...config, labels: notificationLabels() }),
  );
}

interface BluetoothResumeStore {
  config: BluetoothResumeConfig;
  reload: () => void;
  setEnabled: (enabled: boolean) => void;
  setDeviceEnabled: (address: string, name: string, enabled: boolean) => void;
  updateDevice: (
    address: string,
    patch: Partial<Omit<BluetoothResumeDevice, "name">>,
  ) => void;
}

const useBluetoothResumeBase = create<BluetoothResumeStore>()((set, get) => {
  const commit = (config: BluetoothResumeConfig) => {
    writeBluetoothResumeConfig(config);
    set({ config });
  };
  return {
    config: EMPTY_CONFIG,
    reload: () => set({ config: readBluetoothResumeConfig() }),
    setEnabled: (enabled) => commit({ ...get().config, enabled }),
    // Turning a device off keeps its options, so turning it back on restores them.
    setDeviceEnabled: (address, name, enabled) => {
      const { config } = get();
      const existing = config.devices[address];
      commit({
        ...config,
        devices: {
          ...config.devices,
          [address]: existing
            ? { ...existing, name, enabled }
            : { ...DEFAULT_DEVICE, name, enabled },
        },
      });
    },
    updateDevice: (address, patch) => {
      const { config } = get();
      const existing = config.devices[address];
      if (!existing) return;
      commit({
        ...config,
        devices: { ...config.devices, [address]: { ...existing, ...patch } },
      });
    },
  };
});

export const useBluetoothResume = createSelectors(useBluetoothResumeBase);
export default useBluetoothResumeBase;
