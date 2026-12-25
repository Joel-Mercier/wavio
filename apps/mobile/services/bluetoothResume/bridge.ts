import { requireOptionalNativeModule } from "expo";
import { Platform } from "react-native";

// Provided by `modules/car-auto` (BluetoothResumeModule), Android only: iOS
// gives apps no way to wake on a Bluetooth connection.
type BluetoothResumeNative = {
  notifyReady: () => void;
  getConfig: () => string | null;
  setConfig: (json: string) => void;
  getBondedDevices: () => BondedDevice[] | null;
  isIgnoringBatteryOptimizations: () => boolean;
  openBatteryOptimizationSettings: () => void;
  resumeFinished: (address: string) => void;
  dismissPrompts: () => void;
  testNow: (address: string) => void;
  addListener: (
    event: "resume" | "disconnected",
    listener: (e: Record<string, unknown>) => void,
  ) => { remove: () => void };
};

// Added to expo-audio by patches/expo-audio@*.patch.
type ExpoAudioPauseOrigin = {
  getLastPauseOrigin?: () => PauseOrigin | null;
};

export type BondedDevice = { address: string; name: string };

export type PauseOrigin = { packageName: string; ageMs: number };

export type ResumeRequest = { address: string; name: string; test: boolean };

const Native: BluetoothResumeNative | null =
  Platform.OS === "android"
    ? (requireOptionalNativeModule<BluetoothResumeNative>("BluetoothResume") ??
      null)
    : null;

let expoAudio: ExpoAudioPauseOrigin | null | undefined;

export const BluetoothResumeBridge = {
  available: Native !== null,
  notifyReady: () => Native?.notifyReady(),
  getConfig: () => Native?.getConfig() ?? null,
  setConfig: (json: string) => Native?.setConfig(json),
  getBondedDevices: () => Native?.getBondedDevices() ?? null,
  isIgnoringBatteryOptimizations: () =>
    Native?.isIgnoringBatteryOptimizations() ?? false,
  openBatteryOptimizationSettings: () =>
    Native?.openBatteryOptimizationSettings(),
  resumeFinished: (address: string) => Native?.resumeFinished(address),
  dismissPrompts: () => Native?.dismissPrompts(),
  testNow: (address: string) => Native?.testNow(address),
  onResume: (listener: (request: ResumeRequest) => void) =>
    Native?.addListener("resume", (e) => {
      if (typeof e.address !== "string") return;
      listener({
        address: e.address,
        name: typeof e.name === "string" ? e.name : e.address,
        test: e.test === true,
      });
    }),
  onDisconnected: (listener: (address: string) => void) =>
    Native?.addListener("disconnected", (e) => {
      if (typeof e.address === "string") listener(e.address);
    }),
  getLastPauseOrigin: (): PauseOrigin | null => {
    if (expoAudio === undefined) {
      expoAudio =
        Platform.OS === "android"
          ? requireOptionalNativeModule<ExpoAudioPauseOrigin>("ExpoAudio")
          : null;
    }
    return expoAudio?.getLastPauseOrigin?.() ?? null;
  },
};
