import {
  expectJsonObject,
  gpodderHttp,
  rethrowTyped,
} from "@/services/gpodderSync/http";
import {
  type EpisodeActionChanges,
  type GpodderClient,
  readStringList,
  readTimestamp,
  readUpdateUrls,
  type SubscriptionChanges,
  type UploadResult,
  type WireEpisodeAction,
} from "@/services/gpodderSync/protocol";
import { basicAuthHeader } from "@/utils/basicAuth";

// gpodder.net API v2, also spoken by opodsync, goPodder, rpodder, PodFetch and
// gpodder2go. Subscriptions belong to a device; episode actions to the account.

export const GPODDER_NET_URL = "https://gpodder.net";

type Config = {
  serverUrl: string;
  username: string;
  password: string;
  deviceId: string;
};

function request(config: Config) {
  const user = encodeURIComponent(config.username);
  const device = encodeURIComponent(config.deviceId);
  const auth = basicAuthHeader(config.username, config.password);
  const send = async <T>(
    method: "get" | "post",
    path: string,
    body?: unknown,
    params?: Record<string, string | number>,
  ): Promise<T> => {
    try {
      const rsp = await gpodderHttp.request<T>({
        method,
        baseURL: config.serverUrl,
        url: path,
        data: body,
        params,
        headers: { Authorization: auth },
      });
      return rsp.data;
    } catch (error) {
      rethrowTyped(error);
    }
  };
  return { user, device, send };
}

export type GpodderDevice = {
  id: string;
  caption: string;
  subscriptions: number;
};

// Subscriptions belong to a device on these servers, so the user picks the
// device whose list Wavio should share, or a new one (as AntennaPod does).
export async function signInGpodder(
  config: Omit<Config, "deviceId">,
): Promise<GpodderDevice[]> {
  const { user, send } = request({ ...config, deviceId: "" });
  await send("post", `/api/2/auth/${user}/login.json`);
  try {
    const devices = await send<unknown>("get", `/api/2/devices/${user}.json`);
    if (!Array.isArray(devices)) return [];
    return devices.flatMap((device) => {
      const id = (device as { id?: unknown })?.id;
      if (typeof id !== "string" || !id) return [];
      const { caption, subscriptions } = device as {
        caption?: unknown;
        subscriptions?: unknown;
      };
      return [
        {
          id,
          caption: typeof caption === "string" && caption ? caption : id,
          subscriptions: typeof subscriptions === "number" ? subscriptions : 0,
        },
      ];
    });
  } catch {
    return [];
  }
}

export async function registerGpodderDevice(config: Config): Promise<void> {
  const { user, device, send } = request(config);
  await send("post", `/api/2/devices/${user}/${device}.json`, {
    caption: "Wavio",
    type: "mobile",
  });
}

export function createGpodderNetClient(config: Config): GpodderClient {
  const { user, device, send } = request(config);
  const subscriptionsPath = `/api/2/subscriptions/${user}/${device}.json`;
  const episodesPath = `/api/2/episodes/${user}.json`;

  const toUploadResult = (data: unknown, fallback: number): UploadResult => {
    const body = expectJsonObject(data);
    return {
      timestamp: readTimestamp(body.timestamp, fallback),
      updateUrls: readUpdateUrls(body.update_urls),
    };
  };

  return {
    async getSubscriptionChanges(since): Promise<SubscriptionChanges> {
      const body = expectJsonObject(
        await send("get", subscriptionsPath, undefined, { since }),
      );
      return {
        add: readStringList(body.add),
        remove: readStringList(body.remove),
        timestamp: readTimestamp(body.timestamp, since),
      };
    },
    async uploadSubscriptionChanges(add, remove) {
      return toUploadResult(
        await send("post", subscriptionsPath, { add, remove }),
        0,
      );
    },
    async getEpisodeActions(since): Promise<EpisodeActionChanges> {
      const body = expectJsonObject(
        await send("get", episodesPath, undefined, { since }),
      );
      return {
        actions: Array.isArray(body.actions)
          ? (body.actions as WireEpisodeAction[])
          : [],
        timestamp: readTimestamp(body.timestamp, since),
      };
    },
    async uploadEpisodeActions(actions) {
      return toUploadResult(
        await send(
          "post",
          episodesPath,
          actions.map((action) => ({ ...action, device: config.deviceId })),
        ),
        0,
      );
    },
  };
}
