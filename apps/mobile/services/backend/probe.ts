import axios, { type AxiosInstance } from "axios";
import { smbProbe } from "@/modules/smb";
import { noteSubsonicAuthFailure } from "@/services/auth/credentialFailure";
import { hasNetworkServerType } from "@/services/backend/serverTraits";
import {
  type BackgroundTimer,
  clearBackgroundTimer,
  setBackgroundTimeout,
} from "@/services/backgroundTimer";
import { parseSmbUrl, splitDomainUser } from "@/services/fileSource/smbAddress";
import { isMultistatus } from "@/services/fileSource/webdavMultistatus";
import { buildAuthorizationHeader } from "@/services/jellyfin/index";
import { USER_AGENT } from "@/services/network";
import {
  ensureFreshAccessToken,
  recoverFromUnauthorized,
} from "@/services/oidc/session";
import { subsonicAuthParams } from "@/services/openSubsonic/auth";
import {
  customHeadersForUrl,
  requestHeadersForUrl,
} from "@/services/serverHeaders";
import { useAuthBase } from "@/stores/auth";

// Reachability probe for one specific server URL, used by the failover in
// services/network.ts to decide which of a server's routes to talk to.
//
// Takes the URL as a parameter but reads credentials from the store: a probe
// only runs for a signed-in session, and a server's primary and fallback are two
// routes to the *same* server, so the credentials are identical by construction.

const openSubsonicApiVersion =
  process.env.EXPO_PUBLIC_OPENSUBSONIC_API_VERSION || "";
const clientName = process.env.EXPO_PUBLIC_CLIENT_NAME || "Wavio";

// Default deadline for a single candidate. Kept well under the axios instances'
// 15s timeout so reachability is decided quickly rather than waiting on a real
// query. Callers that must not mistake a slow route for a dead one pass more.
export const PROBE_TIMEOUT_MS = 4000;
// Hard backstop past the request's own timeout. A socket wedged by a network
// change can ignore the abort and never settle; without this the caller's
// in-flight guard would stick forever and every later probe would no-op.
const PROBE_DEADLINE_GRACE_MS = 1000;

/**
 * A throwaway axios client bound to one explicit base URL, with none of the
 * shared instances' interceptors.
 *
 * Bare is a hard requirement for probing, not a convenience: the shared
 * instances log the user out on a Subsonic error 40 (openSubsonic/index.ts) or
 * an HTTP 401 (jellyfin/index.ts). Probing a fallback that sits behind an SSO
 * proxy, or whose credentials differ, would otherwise end the session instead of
 * simply reporting "not usable".
 *
 * `USER_AGENT` is read here rather than at module scope on purpose: this module
 * is imported by services/network.ts, so the cycle leaves it undefined until
 * that module's body has run. By call time it always resolves.
 *
 * `extraHeaders` carries a server's user-configured headers. It's a parameter
 * rather than a store lookup because the login flow probes a server that isn't
 * saved yet (see services/auth/authenticate.ts).
 */
export function createBareClient(
  baseURL: string,
  timeout?: number,
  extraHeaders?: Record<string, string>,
): AxiosInstance {
  return axios.create({
    baseURL,
    headers: {
      "Content-Type": "application/json",
      "User-Agent": USER_AGENT,
      ...extraHeaders,
    },
    ...(timeout ? { timeout } : {}),
  });
}

// Reachable iff the server answers with a valid, authenticated envelope.
//
// "Any HTTP response" is deliberately NOT enough. On a foreign network a LAN
// address like http://192.168.1.10:4533 frequently *does* answer — a router
// admin page, an IP camera, another tenant's NAS — and treating that as reachable
// would pin the whole app to it. The same hazard is documented for login in
// services/auth/authenticate.ts. Requiring the envelope also means a route whose
// credentials don't work there (error 40 / 401) is refused rather than adopted.
//
// A single-sign-on session's token rides along (requestHeadersForUrl carries
// the session's credentials), and a 401 gets one forced refresh and a second
// try before counting as a failure. Without that, a token the proxy started
// refusing would read as "server unreachable" — which flips React Query's
// onlineManager and takes the whole app offline over a refreshable token.
async function probeSubsonic(
  url: string,
  signal: AbortSignal,
): Promise<boolean> {
  const ping = () =>
    createBareClient(url, undefined, requestHeadersForUrl(url)).get(
      "/rest/ping",
      {
        signal,
        params: {
          ...subsonicAuthParams(),
          v: openSubsonicApiVersion,
          c: clientName,
          f: "json",
        },
        validateStatus: () => true,
      },
    );
  let response = await ping();
  if (response.status === 401 && (await recoverFromUnauthorized())) {
    response = await ping();
  }
  const envelope = response.data?.["subsonic-response"];
  if (envelope?.status === "ok") return true;
  // Still unusable as a route, but on the session's own address it may be the
  // credentials that died (a revoked API key, a changed password). The app goes
  // offline on this result, so no other request would ever ask: hand it to the
  // corroborated sign-out, which pings twice before ending anything.
  const code = envelope?.error?.code;
  if ((code === 40 || code === 44) && url === useAuthBase.getState().url) {
    noteSubsonicAuthFailure("/rest/ping (probe)", code);
  }
  return false;
}

// `/System/Info` (authenticated), not `/System/Info/Public`: the authenticated
// variant additionally proves the access token is honored on *this* hostname,
// which is the open question when a server has two routes.
async function probeJellyfin(
  url: string,
  signal: AbortSignal,
): Promise<boolean> {
  const { jellyfinAccessToken } = useAuthBase.getState();
  const response = await createBareClient(
    url.replace(/\/+$/, ""),
    undefined,
    customHeadersForUrl(url),
  ).get("/System/Info", {
    signal,
    headers: {
      Authorization: buildAuthorizationHeader(jellyfinAccessToken),
    },
  });
  const version = response.data?.Version;
  if (response.status !== 200 || typeof version !== "string" || !version) {
    return false;
  }
  noteJellyfinVersion(version, jellyfinAccessToken);
  return true;
}

// The probe is the only Jellyfin call that reads the server version on every
// cold start and server switch, and version-gated behaviour (the search
// fallback) depends on it. The token check keeps a probe that outlives a server
// switch from stamping the previous server's version onto the new session.
function noteJellyfinVersion(version: string, probedWith: string | null) {
  const state = useAuthBase.getState();
  if (state.jellyfinAccessToken !== probedWith) return;
  if (state.serverVersion !== version) state.setServerVersion(version);
}

// A `PROPFIND` with `Depth: 0` on the share root, requiring a 207 whose body
// actually parses as a multistatus.
//
// The same standard the other two probes hold to, for the same reason (see
// probeSubsonic): a 200 from *something* at a LAN address proves nothing — on a
// foreign network that address is somebody's router admin page. A parsed
// multistatus is the WebDAV equivalent of the Subsonic envelope check.
async function probeWebdav(url: string, signal: AbortSignal): Promise<boolean> {
  const base = url.replace(/\/+$/, "");
  const response = await createBareClient(base, undefined, {
    ...requestHeadersForUrl(url),
    Depth: "0",
    "Content-Type": "application/xml; charset=utf-8",
  }).request({
    method: "PROPFIND",
    url: "/",
    signal,
    data: PROPFIND_ROOT_BODY,
    responseType: "text",
    transformResponse: [(body: string) => body],
    validateStatus: () => true,
  });
  return response.status === 207 && isMultistatus(response.data as string);
}

const PROPFIND_ROOT_BODY = `<?xml version="1.0" encoding="utf-8"?>
<propfind xmlns="DAV:"><prop><resourcetype/></prop></propfind>`;

// A real SMB connect, authenticate and share-root query, which is as strong a
// check as the other three: nothing but the actual share can answer it. The
// signal is unused because the native side can't be aborted mid-handshake — it
// takes the same budget as a timeout instead, and `probeUrl`'s deadline race is
// the backstop.
async function probeSmb(url: string, timeoutMs: number): Promise<boolean> {
  const target = parseSmbUrl(url);
  if (!target) return false;
  const { username, password } = useAuthBase.getState();
  const { domain, user } = splitDomainUser(username);
  return await smbProbe(
    { ...target, domain, username: user, password },
    timeoutMs,
  );
}

/**
 * Whether `url` is a usable route to the active server right now.
 *
 * Never throws and never reports to Sentry — a failing candidate is an expected
 * outcome on a timer that runs every 12-30s. Always settles.
 */
export async function probeUrl(
  url: string,
  timeoutMs: number = PROBE_TIMEOUT_MS,
): Promise<boolean> {
  const { serverType } = useAuthBase.getState();
  if (!url || !hasNetworkServerType(serverType)) return false;

  // Before the probe's own deadline starts: a refresh is a round trip to the
  // IdP, and spending the probe's budget on it would fail a healthy server.
  await ensureFreshAccessToken();

  const controller = new AbortController();
  const abortTimer = setBackgroundTimeout(() => controller.abort(), timeoutMs);
  let deadlineTimer: BackgroundTimer | undefined;
  const deadline = new Promise<boolean>((resolve) => {
    deadlineTimer = setBackgroundTimeout(
      () => resolve(false),
      timeoutMs + PROBE_DEADLINE_GRACE_MS,
    );
  });
  try {
    const probe = (() => {
      switch (serverType) {
        case "jellyfin":
          return probeJellyfin(url, controller.signal);
        case "webdav":
          return probeWebdav(url, controller.signal);
        case "smb":
          return probeSmb(url, timeoutMs);
        default:
          return probeSubsonic(url, controller.signal);
      }
    })();
    return await Promise.race([probe, deadline]);
  } catch {
    return false;
  } finally {
    clearBackgroundTimer(abortTimer);
    clearBackgroundTimer(deadlineTimer);
  }
}
