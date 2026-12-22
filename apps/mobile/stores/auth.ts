import * as z from "zod";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { getAuthScope, LOCAL_AUTH_SCOPE } from "@/config/authScope";
import { queryClient } from "@/config/queryClient";
import { zustandStorage } from "@/config/storage";
import { smbDisconnect } from "@/modules/smb";
import {
  hasNetworkServerType,
  isSingletonServerType,
  usesSubsonicAuthType,
} from "@/services/backend/serverTraits";
import {
  setImageCacheOwner,
  setSessionBearer,
  setSessionCredentials,
} from "@/services/serverHeaders";
import { oidcSessionKey, useOidcBase } from "@/stores/oidc";
import { useServerExtensionsBase } from "@/stores/serverExtensions";
import {
  headerRowSchema,
  refineFallbackUrl,
  refineHeaderRows,
  refineOidcIssuer,
  type ServerType,
  serverTypeSchema,
} from "@/stores/servers";
import createSelectors from "@/utils/createSelectors";
import { normalizeServerUrl } from "@/utils/serverUrl";

// Side effects to run when the active session is torn down (logout / server
// switch). Lets modules with no import-safe link to the auth store — notably
// services/player.ts — hook into logout without creating an import cycle.
let logoutHandlers: Array<() => void> = [];
export function registerLogoutHandler(handler: () => void): () => void {
  logoutHandlers.push(handler);
  return () => {
    logoutHandlers = logoutHandlers.filter((h) => h !== handler);
  };
}

// `local` servers have no URL or credentials — only filesystem paths picked in
// the UI — so those fields are validated only for remote server types. Errors
// are forwarded at the field path with their locale-aware messages so the login
// form still highlights the right input for remote logins.
export const loginSchema = z
  .object({
    url: z.string().trim(),
    username: z.string().trim(),
    password: z.string().trim(),
    type: serverTypeSchema,
    // Local-server source folders; only relevant when `type === "local"`. The
    // login form always supplies this (defaults to []), so it's required here to
    // match the form's value shape for the StandardSchema validator.
    paths: z.array(z.string()),
    // Sub-path within a network file share to scan (`type === "webdav"`), empty
    // meaning the whole share. Required-but-empty for the same reason as
    // `mtlsAlias`: it keeps the inferred input type matching the form's string
    // default. Any string is valid — a path that doesn't exist is caught by the
    // scan, which reports it far more usefully than a regex could.
    libraryPath: z.string().trim(),
    // Android KeyChain alias for mTLS client-cert auth (remote types, Android
    // only); presence enables mTLS. Required (empty = none) so the inferred
    // input type matches the login form's string default; no refinement.
    mtlsAlias: z.string().trim(),
    // Optional alternative address for the same server (remote types only).
    // Required-but-empty for the same reason as `mtlsAlias`.
    fallbackUrl: z.string().trim(),
    // User-defined headers for a proxy-fronted server (remote types only).
    // Always present (the form keeps a trailing empty row); validated in the
    // refine.
    headers: z.array(headerRowSchema),
    // Force Subsonic legacy password auth for this server (remote Subsonic
    // types only). Always present, defaulting to false = negotiate as usual.
    plainPasswordAuth: z.boolean(),
    // Which sign-in button was pressed. "oidc" signs in through the server's
    // SSO proxy, where the username and password become optional — the proxy
    // vouches for the user (see services/oidc/). "apiKey" signs in with an
    // OpenSubsonic API key typed into the password field; the server names the
    // user, so the username is optional too.
    authMethod: z.enum(["password", "oidc", "apiKey"]),
    // Manual SSO settings, for a proxy that doesn't publish where its sign-in
    // lives. Both empty means discover them.
    oidcIssuer: z.string().trim(),
    oidcClientId: z.string().trim(),
  })
  .superRefine((data, ctx) => {
    if (!hasNetworkServerType(data.type)) return;
    refineFallbackUrl(data.fallbackUrl, ctx);
    refineHeaderRows(data.headers, ctx);
    const url = z.url().min(1).trim().safeParse(data.url);
    if (!url.success) {
      ctx.addIssue({
        code: "custom",
        path: ["url"],
        message: url.error.issues[0]?.message,
      });
    }
    refineOidcIssuer(
      data.authMethod === "oidc" && usesSubsonicAuthType(data.type),
      data.oidcIssuer,
      ctx,
    );
    // Single sign-on hides the credential fields: the proxy vouches for the
    // user. Only the Subsonic backends offer it.
    if (data.authMethod === "oidc" && usesSubsonicAuthType(data.type)) return;
    const apiKey =
      data.authMethod === "apiKey" && usesSubsonicAuthType(data.type);
    const username = z.string().min(1).trim().safeParse(data.username);
    if (!apiKey && !username.success) {
      ctx.addIssue({
        code: "custom",
        path: ["username"],
        message: username.error.issues[0]?.message,
      });
    }
    const password = z.string().min(1).trim().safeParse(data.password);
    if (!password.success) {
      ctx.addIssue({
        code: "custom",
        path: ["password"],
        message: password.error.issues[0]?.message,
      });
    }
  });

export type NavidromeNativeSession = {
  token: string;
  userId: string;
  isAdmin: boolean;
};

export type JellyfinSession = {
  accessToken: string;
  userId: string;
  isAdmin: boolean;
};

// How the session proves who it is. "oidc" sessions carry an access token from
// the server's single-sign-on proxy (stores/oidc.ts), with or without a
// Subsonic password behind it. "apiKey" sessions hold an OpenSubsonic API key
// in `password` and send it as `apiKey` alone (services/openSubsonic/auth.ts).
// Navidrome accepts a key on its Subsonic API only, so such a session never has
// a native one: see sessionCapabilityOverrides.
export type AuthMethod = "password" | "oidc" | "apiKey";

export type LoginOptions = {
  serverType?: ServerType;
  authMethod?: AuthMethod;
  navidrome?: NavidromeNativeSession | null;
  jellyfin?: JellyfinSession | null;
  subsonicSalt?: string | null;
  subsonicToken?: string | null;
  useTokenAuth?: boolean;
};

export type LoginParams = LoginOptions & {
  // Identity of the server row this session belongs to. Together with
  // `username` it forms the storage scope (see config/storage.ts), so it must
  // always be a real `Server.id` — an empty value would bucket the session into
  // a shared, colliding scope.
  serverId: string;
  // The route this session talks to. Unlike `serverId` this is free to change
  // (see the fallback URL failover in services/network.ts) and is deliberately
  // NOT part of the storage scope.
  url: string;
  username: string;
  password: string;
};

type AuthStore = {
  serverId: string;
  url: string;
  username: string;
  password: string;
  isAuthenticated: boolean;
  serverType: ServerType;
  authMethod: AuthMethod;
  token: string | null;
  userId: string | null;
  isAdmin: boolean;
  hasNavidromeNative: boolean;
  jellyfinAccessToken: string | null;
  jellyfinUserId: string | null;
  serverVersion: string | null;
  subsonicSalt: string | null;
  subsonicToken: string | null;
  // When this session signed in. Changes on every sign-in, which is what lets
  // a cover with no version in its id be fetched again (utils/imageCacheKey.ts)
  // when the request itself carries nothing that changes.
  signedInAt: number | null;
  // Whether this session authenticates with Subsonic token+salt (`t`/`s`) or
  // falls back to password auth (`p`) for servers that reject token auth
  // (OpenSubsonic error 41/42, e.g. LMS/Lyrion's Subsonic bridge).
  useTokenAuth: boolean;
  login: (params: LoginParams) => void;
  setActiveUrl: (url: string) => void;
  setNavidromeSession: (session: NavidromeNativeSession | null) => void;
  setJellyfinSession: (session: JellyfinSession | null) => void;
  setServerType: (type: ServerType) => void;
  setToken: (token: string) => void;
  setPassword: (password: string) => void;
  setServerVersion: (version: string | null) => void;
  logout: () => void;
};

export const useAuthBase = create<AuthStore>()(
  persist(
    (set) => ({
      serverId: "",
      url: "",
      username: "",
      password: "",
      isAuthenticated: false,
      serverType: "navidrome",
      authMethod: "password",
      token: null,
      userId: null,
      isAdmin: false,
      hasNavidromeNative: false,
      jellyfinAccessToken: null,
      jellyfinUserId: null,
      serverVersion: null,
      subsonicSalt: null,
      subsonicToken: null,
      signedInAt: null,
      useTokenAuth: true,
      login: ({
        serverId,
        url,
        username,
        password,
        ...options
      }: LoginParams) => {
        const serverType = options.serverType ?? "navidrome";
        const navidrome = options.navidrome ?? null;
        const jellyfin = options.jellyfin ?? null;
        set({
          serverId: serverId.trim(),
          url: normalizeServerUrl(url),
          username: username.trim(),
          password: password.trim(),
          isAuthenticated: true,
          serverType,
          authMethod: options.authMethod ?? "password",
          token: navidrome?.token ?? null,
          userId: jellyfin?.userId ?? navidrome?.userId ?? null,
          isAdmin: jellyfin?.isAdmin ?? navidrome?.isAdmin ?? false,
          hasNavidromeNative: !!navidrome,
          jellyfinAccessToken: jellyfin?.accessToken ?? null,
          jellyfinUserId: jellyfin?.userId ?? null,
          subsonicSalt: options.subsonicSalt ?? null,
          subsonicToken: options.subsonicToken ?? null,
          signedInAt: Date.now(),
          useTokenAuth: options.useTokenAuth ?? true,
        });
      },
      // Repoint the session at a different route for the same server (primary <->
      // fallback failover). Deliberately touches only `url`: the storage scope is
      // keyed on `serverId`, so swapping routes must not disturb any other state.
      setActiveUrl: (url: string) => {
        set({ url: normalizeServerUrl(url) });
      },
      setNavidromeSession: (session: NavidromeNativeSession | null) => {
        set({
          token: session?.token ?? null,
          userId: session?.userId ?? null,
          isAdmin: session?.isAdmin ?? false,
          hasNavidromeNative: !!session,
        });
      },
      setJellyfinSession: (session: JellyfinSession | null) => {
        set({
          jellyfinAccessToken: session?.accessToken ?? null,
          jellyfinUserId: session?.userId ?? null,
          userId: session?.userId ?? null,
          isAdmin: session?.isAdmin ?? false,
        });
      },
      setServerType: (type: ServerType) => {
        set({ serverType: type });
      },
      setToken: (token: string) => {
        set({ token });
      },
      setPassword: (password: string) => {
        set({ password });
      },
      setServerVersion: (version: string | null) => {
        set({ serverVersion: version });
      },
      logout: () => {
        // Tear down playback (stop audio, clear the now-playing notification and
        // the queue) before credentials and caches are wiped, so nothing keeps
        // playing or tries to talk to the server we're leaving.
        for (const handler of logoutHandlers) {
          try {
            handler();
          } catch {}
        }
        set({
          serverId: "",
          url: "",
          username: "",
          password: "",
          isAuthenticated: false,
          serverType: "navidrome",
          authMethod: "password",
          token: null,
          userId: null,
          isAdmin: false,
          hasNavidromeNative: false,
          jellyfinAccessToken: null,
          jellyfinUserId: null,
          serverVersion: null,
          subsonicSalt: null,
          subsonicToken: null,
          signedInAt: null,
          useTokenAuth: true,
        });
        // Wipe every cached server response so reconnecting to a different
        // server (or user) never shows stale content that isn't backed by a
        // zustand store. Cancel in-flight queries first so their results can't
        // repopulate the cache after it's cleared.
        queryClient.cancelQueries();
        queryClient.clear();
        // Forget the previous server's advertised OpenSubsonic extensions.
        useServerExtensionsBase.getState().reset();
      },
    }),
    {
      name: "auth",
      storage: createJSONStorage(() => zustandStorage),
      version: 5,
      migrate: (persistedState, version) => {
        const state = persistedState as Partial<AuthStore> | undefined;
        if (!state || version >= 5) return persistedState as AuthStore;
        const url = normalizeServerUrl(state.url ?? "");
        if (version === 4) return { ...state, url } as AuthStore;
        return {
          ...state,
          url,
          serverType: state.serverType ?? "navidrome",
          jellyfinAccessToken: state.jellyfinAccessToken ?? null,
          jellyfinUserId: state.jellyfinUserId ?? null,
          // Existing sessions authenticated with token+salt, so default to true
          // — but only if they actually carry a token and salt. Claiming token
          // auth without one makes every request go out with no credentials at
          // all, which a server answers with error 40: a session that can never
          // succeed. Password auth is the honest fallback (see subsonicAuthParams).
          useTokenAuth:
            state.subsonicToken && state.subsonicSalt
              ? (state.useTokenAuth ?? true)
              : false,
          // v4: `serverId` became the storage scope's identity. It can't be
          // resolved here — that needs the `servers` store, whose rehydration
          // order relative to this one isn't guaranteed — so it's back-filled by
          // services/storageScopeMigration.ts, which runs before first render.
          serverId: state.serverId ?? "",
        } as AuthStore;
      },
    },
  ),
);

// Keep services/serverHeaders in step with the session's credentials. A network
// file share authenticates every request with HTTP Basic, and the pieces that
// need it — the player, the downloader, the waveform analyser, the scan's tag
// reads — are native fetchers that resolve headers per host rather than going
// through an axios instance. Pushing from here (instead of letting that module
// read this one) keeps the Sentry/query-client graph out of every network path.
const publishSessionCredentials = (state: AuthStore): void => {
  setSessionCredentials(
    state.serverType === "webdav" && state.password
      ? {
          serverId: state.serverId,
          username: state.username,
          password: state.password,
        }
      : null,
  );
};
publishSessionCredentials(useAuthBase.getState());
useAuthBase.subscribe(publishSessionCredentials);

// The SSO half of the same job. Also re-run on every token store change, which
// is how a refreshed access token reaches the player and image loader.
const publishSessionBearer = (): void => {
  const { isAuthenticated, authMethod, serverId, username } =
    useAuthBase.getState();
  const accessToken =
    isAuthenticated && authMethod === "oidc"
      ? useOidcBase.getState().sessions[oidcSessionKey(serverId, username)]
          ?.accessToken
      : undefined;
  setSessionBearer(accessToken ? { serverId, accessToken } : null);
};
publishSessionBearer();
useAuthBase.subscribe(publishSessionBearer);
useOidcBase.subscribe(publishSessionBearer);

// Image cache keys are scoped to the signed-in (server, user), like every other
// piece of per-account state.
const publishImageCacheOwner = (state: AuthStore): void => {
  setImageCacheOwner(
    state.isAuthenticated && state.serverId && state.username
      ? {
          serverId: state.serverId,
          username: state.username,
          url: state.url,
          signedInAt: state.signedInAt,
        }
      : null,
  );
};
publishImageCacheOwner(useAuthBase.getState());
useAuthBase.subscribe(publishImageCacheOwner);

// SMB is the other half of that: its credentials stay inside the native module,
// which holds an authenticated session and a bound loopback listener for as long
// as the share is the active server. Release both when it stops being — otherwise
// switching away leaves an idle TCP session on the user's NAS and a token still
// mapped to the old share's credentials. A stale session would also heal itself on
// the next call (the cache is keyed on the target), so this is about releasing
// what nothing is going to ask for again.
let smbSessionActive = useAuthBase.getState().serverType === "smb";
useAuthBase.subscribe((state) => {
  const active = state.serverType === "smb";
  if (smbSessionActive && !active) void smbDisconnect();
  smbSessionActive = active;
});

// The active session's storage scope. Every scoped store, the query cache, the
// download directory and the local SQLite file resolve their bucket through
// this, so it is the single definition of "whose data is this".
//
// Deliberately independent of `url`: swapping routes (primary <-> fallback) must
// never move the scope, or the app would tear down and re-hydrate as if it were
// a different server. See services/network.ts.
export function currentAuthScope(): string {
  const { serverId, username, serverType } = useAuthBase.getState();
  if (isSingletonServerType(serverType)) return LOCAL_AUTH_SCOPE;
  return getAuthScope(serverId, username);
}

// Reactive counterpart of `currentAuthScope`, for components that must re-render
// when the active scope changes. Returns undefined when no session is scoped
// yet, so callers can distinguish "signed out" from a real scope.
export function useCurrentAuthScope(): string | undefined {
  const serverId = useAuthBase((s) => s.serverId);
  const username = useAuthBase((s) => s.username);
  const serverType = useAuthBase((s) => s.serverType);
  if (isSingletonServerType(serverType)) return LOCAL_AUTH_SCOPE;
  if (!serverId || !username) return undefined;
  return getAuthScope(serverId, username);
}

const useAuth = createSelectors(useAuthBase);

export default useAuth;
