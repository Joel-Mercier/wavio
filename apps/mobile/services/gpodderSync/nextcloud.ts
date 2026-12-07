import * as WebBrowser from "expo-web-browser";
import { backgroundSleep } from "@/services/backgroundTimer";
import {
  expectJsonObject,
  GpodderNotFoundError,
  gpodderHttp,
  rethrowTyped,
} from "@/services/gpodderSync/http";
import {
  type EpisodeActionChanges,
  type GpodderClient,
  readStringList,
  readTimestamp,
  type SubscriptionChanges,
  type WireEpisodeAction,
} from "@/services/gpodderSync/protocol";
import { basicAuthHeader } from "@/utils/basicAuth";

// The Nextcloud GPodder Sync app (github.com/thrillfall/nextcloud-gpodder): the
// gpodder.net payloads on flat paths, with no devices and an app password.

type Config = { serverUrl: string; username: string; password: string };

const BASE = "/index.php/apps/gpoddersync";

function sender(config: Config) {
  const auth = basicAuthHeader(config.username, config.password);
  return async <T>(
    method: "get" | "post",
    path: string,
    body?: unknown,
    params?: Record<string, string | number | boolean>,
  ): Promise<T> => {
    try {
      const rsp = await gpodderHttp.request<T>({
        method,
        baseURL: config.serverUrl,
        url: `${BASE}${path}`,
        data: body,
        params,
        headers: { Authorization: auth },
      });
      return rsp.data;
    } catch (error) {
      rethrowTyped(error);
    }
  };
}

export function createNextcloudClient(config: Config): GpodderClient {
  const send = sender(config);
  return {
    async getSubscriptionChanges(since): Promise<SubscriptionChanges> {
      const body = expectJsonObject(
        await send("get", "/subscriptions", undefined, { since }),
      );
      return {
        add: readStringList(body.add),
        remove: readStringList(body.remove),
        timestamp: readTimestamp(body.timestamp, since),
      };
    },
    async uploadSubscriptionChanges(add, remove) {
      const body = expectJsonObject(
        await send("post", "/subscription_change/create", { add, remove }),
      );
      return { timestamp: readTimestamp(body.timestamp, 0), updateUrls: [] };
    },
    // Without allActions the app returns play actions only, and a "new" is how
    // another device says an episode was marked unplayed.
    async getEpisodeActions(since): Promise<EpisodeActionChanges> {
      const body = expectJsonObject(
        await send("get", "/episode_action", undefined, {
          since,
          allActions: true,
        }),
      );
      return {
        actions: Array.isArray(body.actions)
          ? (body.actions as WireEpisodeAction[])
          : [],
        timestamp: readTimestamp(body.timestamp, since),
      };
    },
    async uploadEpisodeActions(actions) {
      const body = expectJsonObject(
        await send("post", "/episode_action/create", actions),
      );
      return { timestamp: readTimestamp(body.timestamp, 0), updateUrls: [] };
    },
  };
}

// Proves the app password and that the GPodder Sync app is installed.
export async function verifyNextcloud(config: Config): Promise<void> {
  await createNextcloudClient(config).getSubscriptionChanges(
    Math.floor(Date.now() / 1000),
  );
}

export type NextcloudLoginResult =
  | { status: "connected"; username: string; appPassword: string }
  | { status: "notAuthorized" };

// Nextcloud keeps a login flow open for 20 minutes.
const POLL_INTERVAL_MS = 2_000;
const POLL_AFTER_CLOSE_MS = 10_000;
const FLOW_LIFETIME_MS = 20 * 60_000;

type Credentials = { loginName: string; appPassword: string };

async function pollOnce(
  endpoint: string,
  token: string,
): Promise<Credentials | null> {
  try {
    const rsp = await gpodderHttp.post(
      endpoint,
      `token=${encodeURIComponent(token)}`,
      { headers: { "Content-Type": "application/x-www-form-urlencoded" } },
    );
    const body = expectJsonObject(rsp.data);
    if (
      typeof body.loginName === "string" &&
      typeof body.appPassword === "string"
    ) {
      return { loginName: body.loginName, appPassword: body.appPassword };
    }
    return null;
  } catch {
    // 404 is "not granted yet"; anything else is a blip in a flow the user is
    // still completing in the browser, so the next poll tries again until the
    // flow expires.
    return null;
  }
}

/**
 * Login Flow v2: Nextcloud hands out a login page and a poll token, the user
 * grants access in the browser, and polling the token yields an app password.
 * No redirect comes back to the app, so the browser closing is the normal end
 * of the flow and a few last polls decide the outcome.
 */
export async function loginWithNextcloud(
  serverUrl: string,
): Promise<NextcloudLoginResult> {
  let flow: { login: string; token: string; endpoint: string };
  try {
    const rsp = await gpodderHttp.post(`${serverUrl}/index.php/login/v2`);
    const body = expectJsonObject(rsp.data);
    const poll = expectJsonObject(body.poll);
    if (
      typeof body.login !== "string" ||
      typeof poll.token !== "string" ||
      typeof poll.endpoint !== "string"
    ) {
      throw new GpodderNotFoundError();
    }
    flow = { login: body.login, token: poll.token, endpoint: poll.endpoint };
  } catch (error) {
    rethrowTyped(error);
  }

  let credentials: Credentials | null = null;
  let browserClosedAt: number | null = null;
  const startedAt = Date.now();
  const polling = (async () => {
    while (!credentials) {
      credentials = await pollOnce(flow.endpoint, flow.token);
      if (credentials) {
        // iOS only: an Android Custom Tab can't be closed from the app, so
        // there the user closes it after Nextcloud's "account connected".
        try {
          WebBrowser.dismissAuthSession();
        } catch {}
        return;
      }
      const now = Date.now();
      if (now - startedAt > FLOW_LIFETIME_MS) return;
      if (
        browserClosedAt !== null &&
        now - browserClosedAt > POLL_AFTER_CLOSE_MS
      )
        return;
      await backgroundSleep(POLL_INTERVAL_MS);
    }
  })().catch(() => undefined);

  await WebBrowser.openAuthSessionAsync(flow.login).catch(() => undefined);
  browserClosedAt = Date.now();
  await polling;

  const granted = credentials as Credentials | null;
  if (!granted) return { status: "notAuthorized" };
  return {
    status: "connected",
    username: granted.loginName,
    appPassword: granted.appPassword,
  };
}
