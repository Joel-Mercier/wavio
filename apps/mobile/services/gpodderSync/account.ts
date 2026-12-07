import {
  GPODDER_NET_URL,
  type GpodderDevice,
  registerGpodderDevice,
  signInGpodder,
} from "@/services/gpodderSync/gpodderNet";
import { normalizeSyncServerUrl } from "@/services/gpodderSync/http";
import {
  loginWithNextcloud,
  verifyNextcloud,
} from "@/services/gpodderSync/nextcloud";
import {
  abandonGpodderSync,
  syncGpodderNow,
} from "@/services/gpodderSync/sync";
import { useGpodderSyncBase } from "@/stores/gpodderSync";

// The device id is per install, generated here as the API asks, and kept across
// reconnections to the same account so its device list doesn't fill with
// duplicates.
function deviceIdFor(serverUrl: string, username: string): string {
  const stored = useGpodderSyncBase.getState();
  if (
    stored.deviceId &&
    stored.serverUrl === serverUrl &&
    stored.username === username
  ) {
    return stored.deviceId;
  }
  return `wavio-${Math.random().toString(36).slice(2, 10)}`;
}

export type GpodderAccount = {
  serverUrl: string;
  username: string;
  password: string;
  devices: GpodderDevice[];
  newDeviceId: string;
};

export async function signInGpodderAccount(input: {
  serverUrl: string;
  username: string;
  password: string;
}): Promise<GpodderAccount> {
  const serverUrl = normalizeSyncServerUrl(input.serverUrl) || GPODDER_NET_URL;
  const username = input.username.trim();
  const credentials = { serverUrl, username, password: input.password };
  const devices = await signInGpodder(credentials);
  return {
    ...credentials,
    devices,
    newDeviceId: deviceIdFor(serverUrl, username),
  };
}

export async function connectGpodder(
  account: GpodderAccount,
  deviceId: string,
): Promise<void> {
  const config = {
    serverUrl: account.serverUrl,
    username: account.username,
    password: account.password,
    deviceId,
  };
  if (!account.devices.some((device) => device.id === deviceId)) {
    await registerGpodderDevice(config);
  }
  abandonGpodderSync();
  useGpodderSyncBase.getState().connect({ provider: "gpodder", ...config });
  void syncGpodderNow();
}

export async function connectNextcloud(
  rawServerUrl: string,
): Promise<"connected" | "notAuthorized"> {
  const serverUrl = normalizeSyncServerUrl(rawServerUrl);
  const result = await loginWithNextcloud(serverUrl);
  if (result.status === "notAuthorized") return "notAuthorized";
  const config = {
    serverUrl,
    username: result.username,
    password: result.appPassword,
  };
  await verifyNextcloud(config);
  abandonGpodderSync();
  useGpodderSyncBase
    .getState()
    .connect({ provider: "nextcloud", deviceId: "", ...config });
  void syncGpodderNow();
  return "connected";
}

export function disconnectGpodderSync(): void {
  abandonGpodderSync();
  useGpodderSyncBase.getState().disconnect();
}
