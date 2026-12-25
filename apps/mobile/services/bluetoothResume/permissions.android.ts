import { PermissionsAndroid, Platform } from "react-native";
import { requestPostNotifications } from "@/services/notificationPermission";

const ANDROID_12 = 31;

// Nearby devices (Android 12+) is what lets the app read the paired list and
// receive the connection broadcasts at all; notifications only make the
// "Resuming playback" notice visible, so declining it doesn't block anything.
export async function requestBluetoothResumePermissions(): Promise<boolean> {
  if (Number(Platform.Version) >= ANDROID_12) {
    const result = await PermissionsAndroid.request(
      PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
    );
    if (result !== PermissionsAndroid.RESULTS.GRANTED) return false;
  }
  await requestPostNotifications();
  return true;
}
