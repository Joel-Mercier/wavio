import axios from "axios";
import i18n from "@/config/i18n";
import { smbProbe } from "@/modules/smb";
import {
  getCertificateInfo,
  isCertificateTrusted,
  isSSLError,
  isSslTrustAvailable,
} from "@/modules/ssl-trust";
import { createBareClient } from "@/services/backend/probe";
import { hasNetworkServerType } from "@/services/backend/serverTraits";
import {
  parseSmbUrl,
  type SmbTarget,
  splitDomainUser,
} from "@/services/fileSource/smbAddress";
import { isMultistatus } from "@/services/fileSource/webdavMultistatus";
import { authenticateByName as jellyfinAuthenticate } from "@/services/jellyfin/auth";
import { nativeLogin } from "@/services/navidrome/auth";
import { idTokenClaims } from "@/services/oidc/idToken";
import { openSubsonicErrorCodes } from "@/services/openSubsonic";
import {
  computeSubsonicToken,
  encodePasswordParam,
  generateSalt,
  isCredentialErrorCode,
} from "@/services/openSubsonic/auth";
import type { AuthMethod } from "@/stores/auth";
import type { ServerType } from "@/stores/servers";
import { basicAuthHeader } from "@/utils/basicAuth";

// Options object accepted by the auth store's `login()`. Produced here so both
// the login form and the silent server-switch screen share one authentication
// path. Backend-agnostic, hence it lives in services/ root rather than under a
// single backend dir.
export type RemoteLoginOptions = {
  serverType: ServerType;
  navidrome?: {
    token: string;
    userId: string;
    isAdmin: boolean;
  } | null;
  jellyfin?: {
    accessToken: string;
    userId: string;
    isAdmin: boolean;
  } | null;
  subsonicSalt?: string | null;
  subsonicToken?: string | null;
  useTokenAuth?: boolean;
  authMethod?: AuthMethod;
  // The server's own spelling of the signed-in user, when it told us rather
  // than the user typing it: a single-sign-on session learns who it is from
  // the proxy. Overrides the typed username when present.
  username?: string;
};

// Tokens from a single-sign-on sign-in (services/oidc/signIn.ts). The proxy in
// front of the server checks the access token; the ID token only offers a
// username hint the server then has to confirm.
export type OidcCredentials = { accessToken: string; idToken?: string };

// Thrown when the server's TLS certificate isn't trusted (self-signed / unknown
// CA). Carries the URL so the login UI can offer to inspect and trust the cert
// (Trust-On-First-Use) and then retry.
export class SslUntrustedError extends Error {
  url: string;
  constructor(url: string) {
    super("SSL certificate not trusted");
    this.name = "SslUntrustedError";
    this.url = url;
  }
}

// Thrown when the server rejected the credentials themselves: a mistyped
// password, a username that doesn't exist, an unsupported auth mechanism. The
// user has something to correct, so the login screen shows `message` (already
// localized) and errorReporting.isExpectedNoise drops it by name — otherwise
// every wrong password on every device raises an Issue, one per language.
export class InvalidCredentialsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidCredentialsError";
  }
}

// Thrown when the server refused the login for a reason that is NOT a bad
// credential: a Subsonic envelope carrying an error code, an address that
// answers but isn't a WebDAV share, an SMB host with no such share. Unlike
// `InvalidCredentialsError` these are reported, so `message` is a stable English
// diagnostic and the localized copy the user reads travels beside it.
//
// Throwing the translated string as `message` is what made these unreadable in
// Sentry: the Issue title was whichever language the last reporter's phone was
// set to, and the Subsonic error code — the one fact separating a wrong base
// path from a genuine server-side rejection — never left the device.
export class LoginFailedError extends Error {
  readonly userMessage: string;
  readonly subsonicCode?: number;
  constructor(message: string, userMessage: string, subsonicCode?: number) {
    super(message);
    this.name = "LoginFailedError";
    this.userMessage = userMessage;
    this.subsonicCode = subsonicCode;
  }
}

// A server that takes API keys only: it refused the password itself (`p`),
// not just token auth, with error 42. Carries the server's `helpUrl` (the
// spec's pointer to where keys are made) when it sent a usable one.
export class ApiKeyRequiredError extends LoginFailedError {
  readonly helpUrl: string | null;
  constructor(code: number, helpUrl: string | null) {
    super(
      `Subsonic login rejected: error code ${code}, password auth not accepted`,
      i18n.t("auth.login.apiKeyRequired"),
      code,
    );
    this.name = "ApiKeyRequiredError";
    this.helpUrl = helpUrl;
  }
}

// Navidrome's key format. A key typed into the password field fails as a wrong
// password, because Navidrome never accepts one beside token auth.
const NAVIDROME_API_KEY = /^nds_[0-9A-Za-z]{22}$/;

export function looksLikeNavidromeApiKey(value: string): boolean {
  return NAVIDROME_API_KEY.test(value.trim());
}

function webHelpUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const { protocol } = new URL(value);
    return protocol === "https:" || protocol === "http:" ? value : null;
  } catch {
    return null;
  }
}

// The copy a failed login should show. Every other error still says what it
// says; only `LoginFailedError` keeps its user-facing text out of `message`.
export function loginFailureMessage(error: unknown): string {
  if (error instanceof LoginFailedError) return error.userMessage;
  return error instanceof Error ? error.message : String(error);
}

// The `status` a failed login should be reported under: the HTTP status when
// the server answered with one, otherwise the Subsonic error code. A rejected
// Subsonic envelope arrives over HTTP 200, so without this the tag is empty for
// exactly the failures that need triaging.
export function loginFailureStatus(error: unknown): number | undefined {
  if (axios.isAxiosError(error)) return error.response?.status;
  return error instanceof LoginFailedError ? error.subsonicCode : undefined;
}

// Longer than the reachability probe's budget: this runs once, with the user
// watching, and an SMB handshake against a NAS waking from sleep is slow.
const SMB_LOGIN_TIMEOUT_MS = 12000;

/**
 * i18n key explaining why a URL that answered isn't usable as a WebDAV share.
 *
 * The distinction is worth drawing because the fixes differ: a blocked PROPFIND
 * is a server/proxy setting, a 404 is the wrong base path (Nextcloud in
 * particular hides its share under `/remote.php/dav/files/<user>`), and a
 * redirect means an auth portal is intercepting the request.
 */
function webdavSetupHint(status: number): string {
  if (status === 405 || status === 501) return "auth.login.webdavMethodBlocked";
  if (status === 404) return "auth.login.webdavPathNotFound";
  if (status >= 300 && status < 400) return "auth.login.webdavRedirected";
  return "auth.login.webdavNotAShare";
}

/**
 * Turns the native module's coded SMB failures into the message the login screen
 * should show. Only a rejected credential is an `InvalidCredentialsError` — the
 * rest are the user's *address*, or the server's configuration, which the sign-in
 * flow can't fix by re-prompting for a password.
 */
function translateSmbFailure(error: unknown, target: SmbTarget): Error {
  const code = (error as { code?: unknown })?.code;
  if (code === "ERR_SMB_AUTH") {
    return new InvalidCredentialsError(
      openSubsonicErrorCodes[40] ?? i18n.t("auth.login.loginErrorMessage"),
    );
  }
  if (code === "ERR_SMB_NO_SHARE") {
    return new LoginFailedError(
      "SMB: no such share on the host",
      i18n.t("auth.login.smbShareNotFound", { share: target.share }),
    );
  }
  if (code === "ERR_SMB_UNREACHABLE") {
    // Keeps the code on the translated error: `isUnreachableError` reads it to
    // decide whether a server's fallback address is worth trying, and without it
    // an SMB share would silently never fail over.
    return Object.assign(
      new LoginFailedError(
        "SMB: host unreachable",
        i18n.t("auth.login.smbUnreachable", { port: target.port }),
      ),
      { code },
    );
  }
  // iOS only: the Swift client implements SMB 2.x but not 3.x, so a share that
  // mandates SMB 3 is refused where Android would connect. Different advice from
  // "check the address", hence its own code.
  if (code === "ERR_SMB_DIALECT") {
    return new LoginFailedError(
      "SMB: host requires SMB 3, client speaks 2.x",
      i18n.t("auth.login.smbDialectUnsupported"),
    );
  }
  return error instanceof Error ? error : new Error(String(error));
}

// A thrown network failure (not a Subsonic credential error) whose message
// looks like a TLS/certificate problem. Walks `message` / `code` / `cause`
// since axios on RN often nests the real reason under a generic wrapper.
function isTlsError(err: unknown): boolean {
  if (err == null) return false;
  const e = err as { message?: unknown; code?: unknown; cause?: unknown };
  const parts: string[] = [];
  if (typeof e.message === "string") parts.push(e.message);
  if (typeof e.code === "string") parts.push(e.code);
  if (e.cause != null) {
    const cause = e.cause as { message?: unknown };
    parts.push(
      typeof cause.message === "string" ? cause.message : String(e.cause),
    );
  }
  return isSSLError(parts.join(" "));
}

// Run a network call, converting a TLS/certificate failure into a typed
// SslUntrustedError so the caller can drive the trust-on-first-use flow.
async function withSslDetection<T>(
  url: string,
  fn: () => Promise<T>,
): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (isTlsError(err)) throw new SslUntrustedError(url);
    // React Native frequently collapses a TLS handshake failure into a generic
    // "Network Error", so the message heuristic above can miss it. For an
    // ambiguous failure on an https URL, probe the certificate directly: if the
    // server presents one the system doesn't trust, it's a trust problem, not
    // an unreachable server. Gated on the native module and a real connection
    // failure (no HTTP response came back).
    if (
      isSslTrustAvailable() &&
      url.toLowerCase().startsWith("https:") &&
      !(axios.isAxiosError(err) && err.response)
    ) {
      try {
        const info = await getCertificateInfo(url);
        // If we've already trusted this host's cert and the request STILL
        // fails, re-prompting is futile — the real problem is elsewhere (an
        // unreachable upstream, a dead endpoint behind the cert, etc.). Surface
        // the original error instead of looping the trust prompt.
        const alreadyTrusted = await isCertificateTrusted(info.hostname);
        if (!info.systemTrusted && !alreadyTrusted) {
          throw new SslUntrustedError(url);
        }
      } catch (probeErr) {
        if (probeErr instanceof SslUntrustedError) throw probeErr;
        // Inspection itself failed (genuinely unreachable): fall through to the
        // original error.
      }
    }
    throw err;
  }
}

// Authenticate against a remote server and return the `login()` options. Does
// not touch any store, so callers stay in control of when the session flips to
// authenticated. Throws on failure (bad credentials, unreachable server,
// untrusted TLS certificate -> SslUntrustedError).
//
// `headers` are the server's user-configured custom headers. They're passed in
// rather than resolved from the servers store because on the login screen the
// server isn't saved yet — `addServer` only runs once authentication succeeds —
// so a store lookup would find nothing and every request to a proxy-fronted
// server would be rejected. Same ordering problem `syncSslClientCertificates`
// solves with its `extra` argument for mTLS.
//
// `forcePasswordAuth` is the user's per-server override (Server.plainPasswordAuth):
// skip token auth entirely and authenticate with `p=enc:<hex>`. Passed in for the
// same reason as `headers` — on the login screen the server isn't saved yet.
//
// `apiKey` means `password` holds an OpenSubsonic API key rather than a
// password (Subsonic backends only); the username is then ignored, because the
// server names the user the key belongs to.
export async function authenticateRemote(
  type: ServerType,
  url: string,
  username: string,
  password: string,
  headers?: Record<string, string>,
  forcePasswordAuth?: boolean,
  oidc?: OidcCredentials,
  apiKey?: boolean,
): Promise<RemoteLoginOptions> {
  const trimmedUrl = url.trim();
  const trimmedUsername = username.trim();
  const trimmedPassword = password.trim();

  if (type === "jellyfin") {
    // Jellyfin answers a bad username/password with a plain 401 — the same
    // correctable input mistake as Subsonic code 40, so give it the same typed
    // error instead of letting a raw AxiosError reach Sentry. The conversion has
    // to happen *outside* withSslDetection: its certificate probe is gated on
    // "no HTTP response came back", which a 401 fails but an InvalidCredentials-
    // Error would pass — turning every mistyped password into a TLS round trip
    // and, on a self-signed host, into a bogus "certificate not trusted".
    const payload = await withSslDetection(trimmedUrl, () =>
      jellyfinAuthenticate(
        trimmedUrl,
        trimmedUsername,
        trimmedPassword,
        headers,
      ),
    ).catch((error) => {
      if (axios.isAxiosError(error) && error.response?.status === 401) {
        throw new InvalidCredentialsError(
          openSubsonicErrorCodes[40] ?? i18n.t("auth.login.loginErrorMessage"),
        );
      }
      throw error;
    });
    return {
      serverType: "jellyfin",
      jellyfin: {
        accessToken: payload.AccessToken,
        userId: payload.User.Id,
        isAdmin: !!payload.User.Policy?.IsAdministrator,
      },
    };
  }

  if (type === "webdav") {
    // There is no login endpoint in WebDAV — credentials are proven by making an
    // authenticated request. A `PROPFIND Depth: 0` on the root is the cheapest
    // one, and requiring a parseable 207 also rules out a URL that answers but
    // isn't a WebDAV share at all (a plain web server, a captive portal).
    const authorization = basicAuthHeader(trimmedUsername, trimmedPassword);
    const response = await withSslDetection(trimmedUrl, () =>
      createBareClient(trimmedUrl.replace(/\/+$/, ""), undefined, {
        ...headers,
        Authorization: authorization,
        Depth: "0",
        "Content-Type": "application/xml; charset=utf-8",
      }).request({
        method: "PROPFIND",
        url: "/",
        data: `<?xml version="1.0" encoding="utf-8"?>\n<propfind xmlns="DAV:"><prop><resourcetype/></prop></propfind>`,
        responseType: "text",
        transformResponse: [(body: string) => body],
        validateStatus: () => true,
      }),
    );
    if (response.status === 401 || response.status === 403) {
      throw new InvalidCredentialsError(
        openSubsonicErrorCodes[40] ?? i18n.t("auth.login.loginErrorMessage"),
      );
    }
    if (response.status !== 207 || !isMultistatus(response.data as string)) {
      // "Not a WebDAV share" used to cover all of these at once, which sent the
      // user to re-check the URL even when the URL was right. They have
      // genuinely different fixes: a 405 means PROPFIND is being blocked (often
      // by a reverse proxy), a 404 means the base path is wrong, and a redirect
      // means a login page is standing in front of the share.
      throw new LoginFailedError(
        `WebDAV: PROPFIND on the share root answered ${response.status}, not a 207 multistatus`,
        i18n.t(webdavSetupHint(response.status)),
      );
    }
    return { serverType: "webdav" };
  }

  if (type === "smb") {
    // Same idea as WebDAV: there is no login step, so credentials are proven by
    // connecting and querying the share root. The native module distinguishes the
    // three ways this goes wrong, which is worth doing here — "wrong password",
    // "no share by that name" and "nothing answered" need very different advice.
    const target = parseSmbUrl(trimmedUrl);
    if (!target) {
      throw new LoginFailedError(
        "SMB: unparseable share URL",
        i18n.t("auth.login.smbUrlInvalid"),
      );
    }
    const { domain, user } = splitDomainUser(trimmedUsername);
    try {
      await smbProbe(
        { ...target, domain, username: user, password: trimmedPassword },
        SMB_LOGIN_TIMEOUT_MS,
      );
    } catch (error) {
      throw translateSmbFailure(error, target);
    }
    return { serverType: "smb" };
  }

  if (!hasNetworkServerType(type)) {
    throw new Error("authenticateRemote does not support on-device libraries");
  }

  if (apiKey) {
    return authenticateApiKey(type, trimmedUrl, trimmedPassword, headers);
  }

  if (oidc && !trimmedPassword) {
    return authenticateSsoOnly(
      type,
      trimmedUrl,
      trimmedUsername,
      oidc,
      headers,
    );
  }
  // SSO in front of a server that still checks its own password: the usual
  // Subsonic sign-in, with the proxy's token on every request. The user's own
  // headers still win, as everywhere else (services/serverHeaders.ts).
  const requestHeaders = oidc
    ? { Authorization: `Bearer ${oidc.accessToken}`, ...headers }
    : headers;

  const subsonicSalt = generateSalt();
  const subsonicToken = await computeSubsonicToken(
    trimmedPassword,
    subsonicSalt,
  );

  const pingClient = createBareClient(trimmedUrl, undefined, requestHeaders);
  const ping = (authParams: Record<string, string>) =>
    pingClient.get("/rest/ping", {
      params: {
        u: trimmedUsername,
        ...authParams,
        v: process.env.EXPO_PUBLIC_OPENSUBSONIC_API_VERSION,
        c: process.env.EXPO_PUBLIC_CLIENT_NAME,
        f: "json",
      },
    });

  // Negotiate the auth mechanism: prefer Subsonic token auth (`t`/`s`), but fall
  // back to password auth (`p`) for servers that reject token auth — LMS/Lyrion's
  // Subsonic bridge answers OpenSubsonic error 41/42 ("mechanism not supported").
  // The user can also opt out of the negotiation entirely, for a server that
  // fails token auth without saying so.
  let useTokenAuth = !forcePasswordAuth;
  let rsp = await withSslDetection(trimmedUrl, () =>
    ping(
      useTokenAuth
        ? { t: subsonicToken, s: subsonicSalt }
        : { p: encodePasswordParam(trimmedPassword) },
    ),
  ).catch((error) => {
    throw oidc ? translateSsoHttpFailure(error) : error;
  });
  let subsonicResponse = rsp.data?.["subsonic-response"];
  let helpUrl = webHelpUrl(subsonicResponse?.error?.helpUrl);
  if (
    useTokenAuth &&
    subsonicResponse?.status !== "ok" &&
    (subsonicResponse?.error?.code === 41 ||
      subsonicResponse?.error?.code === 42)
  ) {
    useTokenAuth = false;
    rsp = await ping({ p: encodePasswordParam(trimmedPassword) });
    subsonicResponse = rsp.data?.["subsonic-response"];
    helpUrl = webHelpUrl(subsonicResponse?.error?.helpUrl) ?? helpUrl;
  }
  if (
    !useTokenAuth &&
    !oidc &&
    subsonicResponse?.status !== "ok" &&
    subsonicResponse?.error?.code === 42
  ) {
    throw new ApiKeyRequiredError(42, helpUrl);
  }

  // A wrong URL (e.g. missing the server's base path) reaches something that
  // isn't Navidrome — a reverse proxy root, a login page, etc. — which answers
  // 200 with a non-Subsonic body. Guard against a missing envelope / error code
  // so we surface the friendly "verify your server" message instead of a raw
  // "Cannot read property 'error' of undefined" TypeError.
  if (subsonicResponse?.status !== "ok") {
    const code = subsonicResponse?.error?.code;
    const userMessage =
      (typeof code === "number" ? openSubsonicErrorCodes[code] : undefined) ??
      i18n.t("auth.login.loginErrorMessage");
    if (isCredentialErrorCode(code)) {
      throw new InvalidCredentialsError(userMessage);
    }
    // Two very different failures reach here and the code is what tells them
    // apart: a numeric one means the server rejected us and said why, while its
    // absence means whatever answered wasn't Subsonic at all — the wrong base
    // path, a proxy root, a captive portal.
    throw new LoginFailedError(
      typeof code === "number"
        ? `Subsonic login rejected: error code ${code}`
        : "Subsonic login: response carries no subsonic-response envelope",
      userMessage,
      typeof code === "number" ? code : undefined,
    );
  }

  let navidrome: RemoteLoginOptions["navidrome"] = null;
  if (type === "navidrome") {
    try {
      const payload = await nativeLogin(
        trimmedUrl,
        trimmedUsername,
        trimmedPassword,
        requestHeaders,
      );
      if (payload?.token && payload?.id) {
        navidrome = {
          token: payload.token,
          userId: payload.id,
          isAdmin: !!payload.isAdmin,
        };
      }
    } catch (err) {
      console.warn(
        "[auth] Navidrome native /auth/login unavailable, falling back to Subsonic-only mode",
        err,
      );
    }
  }

  return {
    serverType: type,
    navidrome,
    subsonicSalt: useTokenAuth ? subsonicSalt : null,
    subsonicToken: useTokenAuth ? subsonicToken : null,
    useTokenAuth,
    authMethod: oidc ? "oidc" : "password",
  };
}

// An SSO proxy answering for the server: say what's wrong with the proxy
// rather than "check your password", which the user doesn't have.
function translateSsoHttpFailure(error: unknown): unknown {
  if (!axios.isAxiosError(error)) return error;
  const status = error.response?.status;
  if (status === 401 || status === 403) {
    return new LoginFailedError(
      `SSO: proxy refused the access token (HTTP ${status})`,
      i18n.t("auth.login.oidcTokenRejected"),
      status,
    );
  }
  return error;
}

type NavidromeHeaderLogin = { id: string; username: string; isAdmin: boolean };

/**
 * Who Navidrome thinks the proxy said we are, read from the web UI's bootstrap
 * config (`window.__APP_CONFIG__.auth`, filled in by its external-auth
 * handler).
 *
 * Fetched for more than the username. Navidrome only creates accounts for
 * proxy-authenticated users when the web UI's page is served — the Subsonic
 * API answers an unknown user with error 40 — so this request is also what lets
 * someone whose first ever visit is from Wavio in at all. The native API's user
 * id and admin flag come with it.
 */
async function navidromeHeaderLogin(
  client: ReturnType<typeof createBareClient>,
): Promise<NavidromeHeaderLogin | null> {
  const response = await client.get("/app/", {
    responseType: "text",
    transformResponse: [(body: string) => body],
    validateStatus: () => true,
  });
  if (response.status !== 200 || typeof response.data !== "string") return null;
  return parseNavidromeHeaderLogin(response.data);
}

export function parseNavidromeHeaderLogin(
  html: string,
): NavidromeHeaderLogin | null {
  // The config is a JSON document serialized *into* a JS string literal.
  const literal = /__APP_CONFIG__\s*=\s*("(?:[^"\\]|\\.)*")/.exec(html)?.[1];
  if (!literal) return null;
  try {
    const config = JSON.parse(JSON.parse(literal));
    const auth = config?.auth;
    if (typeof auth?.username !== "string" || typeof auth?.id !== "string")
      return null;
    return { id: auth.id, username: auth.username, isAdmin: !!auth.isAdmin };
  } catch {
    return null;
  }
}

/**
 * Sign in on the proxy's word alone: no password, the bearer token on every
 * request, and Navidrome's external auth mapping the proxy's user header to an
 * account. The username isn't something the user types — it's whoever the
 * IdP says they are — so it's discovered, in decreasing order of authority.
 */
async function authenticateSsoOnly(
  type: ServerType,
  url: string,
  typedUsername: string,
  oidc: OidcCredentials,
  headers?: Record<string, string>,
): Promise<RemoteLoginOptions> {
  const client = createBareClient(url, undefined, {
    Authorization: `Bearer ${oidc.accessToken}`,
    ...headers,
  });
  const params = {
    v: process.env.EXPO_PUBLIC_OPENSUBSONIC_API_VERSION,
    c: process.env.EXPO_PUBLIC_CLIENT_NAME,
    f: "json",
  };
  const get = (path: string, extra: Record<string, string> = {}) =>
    withSslDetection(url, () =>
      client.get(path, { params: { ...params, ...extra } }),
    ).catch((error) => {
      throw translateSsoHttpFailure(error);
    });

  let navidrome: RemoteLoginOptions["navidrome"] = null;
  let username: string | undefined;
  if (type === "navidrome") {
    const headerLogin = await navidromeHeaderLogin(client).catch(() => null);
    if (headerLogin) {
      username = headerLogin.username;
      // No JWT: the native API accepts the proxy's user header the same way.
      navidrome = {
        token: "",
        userId: headerLogin.id,
        isAdmin: headerLogin.isAdmin,
      };
    }
  }

  const ping = (await get("/rest/ping")).data?.["subsonic-response"];
  if (ping?.status !== "ok") {
    const code = ping?.error?.code;
    // Code 10 (a required parameter is missing): the server never saw the
    // proxy's user header, so it fell back to wanting Subsonic credentials.
    // Navidrome's ExtAuth.TrustedSources doesn't include the proxy.
    if (code === 10) {
      throw new LoginFailedError(
        "SSO: server ignored the proxy's user header (error 10)",
        i18n.t("auth.login.oidcExtAuthMissing"),
        code,
      );
    }
    // Code 40 with a token the proxy accepted: the account doesn't exist.
    if (code === 40) {
      throw new LoginFailedError(
        "SSO: server has no account for the proxy's user (error 40)",
        i18n.t("auth.login.oidcNoServerAccount"),
        code,
      );
    }
    // No envelope: the proxy answered with its sign-in page instead of a 401,
    // and the client followed the redirect into it.
    throw new LoginFailedError(
      typeof code === "number"
        ? `SSO login rejected: error code ${code}`
        : "SSO: response carries no subsonic-response envelope",
      typeof code === "number"
        ? (openSubsonicErrorCodes[code] ??
            i18n.t("auth.login.loginErrorMessage"))
        : i18n.t("auth.login.oidcProxyRedirected"),
      typeof code === "number" ? code : undefined,
    );
  }

  // OpenSubsonic `tokenInfo` names the user whatever authenticated the request.
  if (!username) {
    const info = (await get("/rest/tokenInfo").catch(() => null))?.data?.[
      "subsonic-response"
    ];
    if (info?.status === "ok" && typeof info.tokenInfo?.username === "string")
      username = info.tokenInfo.username;
  }

  // Last, a hint — what the user typed, or what the IdP calls them — that the
  // server must confirm: `getUser` only answers for the requesting user, and
  // returns the account's own spelling.
  if (!username) {
    const claims = idTokenClaims(oidc.idToken);
    const hints = [
      typedUsername,
      claims?.preferred_username,
      claims?.nickname,
      claims?.email,
    ].filter((h): h is string => typeof h === "string" && h.length > 0);
    for (const hint of new Set(hints)) {
      const user = (
        await get("/rest/getUser", { username: hint }).catch(() => null)
      )?.data?.["subsonic-response"];
      if (user?.status === "ok" && typeof user.user?.username === "string") {
        username = user.user.username;
        break;
      }
    }
  }

  if (!username) {
    throw new LoginFailedError(
      "SSO: could not determine the signed-in username",
      i18n.t("auth.login.oidcUsernameUnknown"),
    );
  }

  return {
    serverType: type,
    navidrome,
    subsonicSalt: null,
    subsonicToken: null,
    useTokenAuth: false,
    authMethod: "oidc",
    username,
  };
}

export const API_KEY_EXTENSION = "apiKeyAuthentication";

/**
 * Sign in with an OpenSubsonic API key (the `apiKeyAuthentication` extension;
 * Navidrome 0.65+).
 *
 * The key is sent as `apiKey` and nothing else: the extension forbids `u`
 * beside it, and Navidrome answers error 43 when `u`, `p`, `t`, `s` or `jwt`
 * is present at all. The server names the account through `tokenInfo`, which
 * the extension requires, so the session lands in the same storage scope as a
 * password sign-in for that user.
 *
 * Never a native Navidrome session: `/auth/login` checks the real password
 * only, and no other native route accepts a key. sessionCapabilityOverrides
 * hides what that rules out.
 */
async function authenticateApiKey(
  type: ServerType,
  url: string,
  key: string,
  headers?: Record<string, string>,
): Promise<RemoteLoginOptions> {
  const client = createBareClient(url, undefined, headers);
  const params = {
    v: process.env.EXPO_PUBLIC_OPENSUBSONIC_API_VERSION,
    c: process.env.EXPO_PUBLIC_CLIENT_NAME,
    f: "json",
  };
  const unsupported = (detail: string, code?: number) =>
    new LoginFailedError(
      `API key: ${detail}`,
      i18n.t("auth.login.apiKeyUnsupported"),
      code,
    );

  // Answered without credentials (the spec makes it public), so it can tell
  // "this server has no API keys" apart from "this key is wrong" before the key
  // is ever sent. A server that doesn't answer it at all isn't OpenSubsonic;
  // the ping below then fails with a code that says so.
  const extensions = (
    await withSslDetection(url, () =>
      client.get("/rest/getOpenSubsonicExtensions", {
        params,
        validateStatus: () => true,
      }),
    )
  ).data?.["subsonic-response"];
  if (
    extensions?.status === "ok" &&
    Array.isArray(extensions.openSubsonicExtensions) &&
    !extensions.openSubsonicExtensions.some(
      (extension: { name?: unknown }) => extension?.name === API_KEY_EXTENSION,
    )
  ) {
    throw unsupported("server does not advertise apiKeyAuthentication");
  }

  const authenticated = { ...params, apiKey: key };
  const ping = (await client.get("/rest/ping", { params: authenticated }))
    .data?.["subsonic-response"];
  if (ping?.status !== "ok") {
    const code = ping?.error?.code;
    // 40 or 44: the server takes keys, just not this one (mistyped, revoked).
    if (code === 40 || code === 44) {
      throw new InvalidCredentialsError(
        openSubsonicErrorCodes[44] ?? i18n.t("auth.login.loginErrorMessage"),
      );
    }
    // 10 (`u` is missing) is how a server that predates the extension reads a
    // request carrying only `apiKey`; 41/42 are the spec's "not supported".
    if (code === 10 || code === 41 || code === 42) {
      throw unsupported(`ping rejected with error ${code}`, code);
    }
    throw new LoginFailedError(
      typeof code === "number"
        ? `API key login rejected: error code ${code}`
        : "API key login: response carries no subsonic-response envelope",
      (typeof code === "number" ? openSubsonicErrorCodes[code] : undefined) ??
        i18n.t("auth.login.loginErrorMessage"),
      typeof code === "number" ? code : undefined,
    );
  }

  const info = (
    await client.get("/rest/tokenInfo", {
      params: authenticated,
      validateStatus: () => true,
    })
  ).data?.["subsonic-response"];
  const username =
    info?.status === "ok" && typeof info.tokenInfo?.username === "string"
      ? info.tokenInfo.username.trim()
      : "";
  if (!username) {
    throw new LoginFailedError(
      "API key: tokenInfo did not name the user",
      i18n.t("auth.login.apiKeyUsernameUnknown"),
    );
  }

  return {
    serverType: type,
    navidrome: null,
    subsonicSalt: null,
    subsonicToken: null,
    useTokenAuth: false,
    authMethod: "apiKey",
    username,
  };
}

/**
 * A failure where nothing answered: a timeout, DNS failure, refused connection.
 * An axios error carrying a `response` means the far side *did* reply, so the
 * URL is reachable and the problem lies elsewhere.
 */
function isUnreachableError(err: unknown): boolean {
  // An HTTP request that never got a response: DNS, refused, timeout, TLS.
  if (axios.isAxiosError(err) && !err.response) return true;
  // SMB failures never come back as axios errors — they're native coded
  // exceptions — so without this an SMB server with a fallback address
  // configured would never try it. Only "couldn't reach the host" qualifies: a
  // rejected password or a missing share will fail the same way on the other
  // route, and retrying just doubles the wait before the real message.
  return (err as { code?: unknown })?.code === "ERR_SMB_UNREACHABLE";
}

/**
 * Authenticate against a server's primary URL, falling back to its alternative
 * address when the primary can't be reached at all.
 *
 * Wraps `authenticateRemote` rather than extending it: that function targets one
 * exact URL and stays the retry unit for the certificate-trust flow.
 *
 * Only an *unreachable* primary triggers the fallback:
 * - `SslUntrustedError` is rethrown. It can only be raised when the primary was
 *   actually reached (withSslDetection completes a handshake to inspect the
 *   cert), so it means "reachable but untrusted" — the user has to resolve it,
 *   and quietly using the fallback would hide that.
 * - A credential/envelope error is rethrown. The primary answered and rejected
 *   us; the same credentials would be rejected by the fallback too, and falling
 *   back would replace a precise message with a vague one.
 */
export async function authenticateWithFallback(
  type: ServerType,
  url: string,
  fallbackUrl: string | undefined,
  username: string,
  password: string,
  headers?: Record<string, string>,
  forcePasswordAuth?: boolean,
  oidc?: OidcCredentials,
  apiKey?: boolean,
): Promise<{ options: RemoteLoginOptions; activeUrl: string }> {
  const trimmedUrl = url.trim();
  const trimmedFallback = fallbackUrl?.trim();
  try {
    const options = await authenticateRemote(
      type,
      trimmedUrl,
      username,
      password,
      headers,
      forcePasswordAuth,
      oidc,
      apiKey,
    );
    return { options, activeUrl: trimmedUrl };
  } catch (primaryError) {
    if (!trimmedFallback || !isUnreachableError(primaryError))
      throw primaryError;
    try {
      // Both routes are the same server, so they share one header set — the
      // same assumption that lets them share credentials.
      const options = await authenticateRemote(
        type,
        trimmedFallback,
        username,
        password,
        headers,
        forcePasswordAuth,
        oidc,
        apiKey,
      );
      return { options, activeUrl: trimmedFallback };
    } catch (fallbackError) {
      // The fallback host's certificate isn't trusted yet. Surface *this* error:
      // it carries the fallback's URL, so the trust-on-first-use dialog prompts
      // for the right host and the retry then succeeds.
      if (fallbackError instanceof SslUntrustedError) throw fallbackError;
      // Otherwise report the primary's failure — that's the URL the user typed
      // and expects to hear about.
      throw primaryError;
    }
  }
}
