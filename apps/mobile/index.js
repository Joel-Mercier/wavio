import "expo-router/entry";
// Answers the OS's daily auto-backup slot. Wired here because the slot can boot
// the JS runtime with no UI, the same way a car does.
import { startAutoBackupScheduler } from "./services/autoBackup";
// Starts playback when a chosen Bluetooth device connects. Native boots JS for
// it with no UI at all, so like the car session it can't wait for a screen.
import { startBluetoothResume } from "./services/bluetoothResume/session";
// Wires Android Auto / CarPlay outside of React, so a headless boot (Android
// Auto binding the media service with the app closed) still answers taps.
// Guarded: this runs during entry-module evaluation, where an uncaught throw
// takes the whole app down — including for users who never open the car.
import { startCarAutoSession } from "./services/carAuto/session";
// Keeps the shortcuts store's Favorites pin in step with the setting before any
// rehydrate, headless car boot included.
import { startHomeShortcutsSync } from "./services/homeShortcuts";
// Restores Navidrome's native session for a password sign-in that lost it, so
// the native-only features come back without signing in again.
import { startNavidromeNativeRecovery } from "./services/navidrome/nativeSessionRecovery";
// Tracks connectivity outside React: playback keeps going after the UI closes,
// and the cellular/Wi-Fi settings have to follow the network the whole time.
import { initConnectionType } from "./services/network";
// Keeps a single-sign-on session's access token fresh ahead of expiry while
// anything might use it — a headless car boot plays through the proxy too.
import { startOidcRefreshScheduler } from "./services/oidc/refreshScheduler";
// Keeps the OS media controls pointed at whatever owns playback. Wired here
// rather than from a screen for the same reason: a headless boot has no React
// tree, and a remote session restored at launch still has to claim the controls.
import { startLockScreenMirror } from "./services/playback/lockScreenMirror";
// Moves a stream chosen over a download back to the file when the network or
// its settings stop allowing it, for the same reason.
import { startLoadedSourceWatch } from "./services/player";
// Decides when the unreachable-server recovery poll may run (foreground,
// playing, or a car connected) — including on a headless car boot.
import { startRecoveryPollGate } from "./services/recoveryPollGate";
// Mirrors playback to the Wear OS companion. It has to outlive the UI: a car can
// boot JS with none, and music keeps playing after the app is swiped away.
import { startWearSession } from "./services/wear/session";
// Answers widget buttons tapped while the app was killed (headless boot).
import { startWidgetControls } from "./services/widget";

try {
  startHomeShortcutsSync();
} catch (e) {
  console.warn("[shortcuts] failed to start favorites pin sync", e);
}

try {
  startCarAutoSession();
} catch (e) {
  console.warn("[carauto] failed to start session", e);
}

try {
  startBluetoothResume();
} catch (e) {
  console.warn("[bluetooth] failed to start auto-play", e);
}

try {
  startLockScreenMirror();
} catch (e) {
  console.warn("[lockscreen] failed to start remote mirror", e);
}

try {
  initConnectionType();
} catch (e) {
  console.warn("[network] failed to start connectivity tracking", e);
}

try {
  startLoadedSourceWatch();
} catch (e) {
  console.warn("[player] failed to start the loaded-source watch", e);
}

try {
  startRecoveryPollGate();
} catch (e) {
  console.warn("[network] failed to start recovery poll gate", e);
}

try {
  startNavidromeNativeRecovery();
} catch (e) {
  console.warn("[navidrome] failed to start native session recovery", e);
}

try {
  startOidcRefreshScheduler();
} catch (e) {
  console.warn("[oidc] failed to start token refresh scheduler", e);
}

try {
  startAutoBackupScheduler();
} catch (e) {
  console.warn("[autoBackup] failed to start scheduler", e);
}

try {
  startWidgetControls();
} catch (e) {
  console.warn("[widget] failed to start widget controls", e);
}

try {
  startWearSession();
} catch (e) {
  console.warn("[wear] failed to start session", e);
}
