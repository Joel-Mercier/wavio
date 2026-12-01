import axios from "axios";
import type { NavidromeAuthPayload } from "@/services/navidrome/types";
import { customHeadersForUrl } from "@/services/serverHeaders";
import { useAuthBase } from "@/stores/auth";

export const nativeLogin = async (
  url: string,
  username: string,
  password: string,
  extraHeaders?: Record<string, string>,
): Promise<NavidromeAuthPayload> => {
  const baseURL = url.replace(/\/+$/, "");
  const rsp = await axios
    .create({
      baseURL,
      headers: { "Content-Type": "application/json", ...extraHeaders },
    })
    .post<NavidromeAuthPayload>("/auth/login", { username, password });
  return rsp.data;
};

let reauthPromise: Promise<string | null> | null = null;

function isTransientLoginFailure(error: unknown): boolean {
  if (!axios.isAxiosError(error)) return false;
  const status = error.response?.status;
  return (
    status === undefined || status >= 500 || status === 408 || status === 429
  );
}

// Silently re-acquire the Navidrome native JWT from the stored credentials and
// update the auth store, returning the fresh token. The native token expires on
// its own session timeout and is absent entirely for sessions created before it
// existed (pre-1.0.7 upgrades that never re-logged in), so native-API calls
// must be able to heal themselves. Concurrent callers share one in-flight login
// so a burst of 401s from parallel requests triggers a single /auth/login. Uses
// `nativeLogin` directly (its own axios instance), so a failure here never
// loops back through the native instance's 401 interceptor.
//
// Resolves null when there is no native session to be had: nothing to log in
// with, an API-key session (/auth/login checks the real password only), or a
// server that refused the login. Rejects on a failure that says nothing about
// the session — no answer, a 5xx from a restarting server or its proxy, a 408
// or 429 — so the caller keeps it: dropping it hides every native-only feature
// (sessionCapabilityOverrides).
export const reauthenticateNavidrome = (): Promise<string | null> => {
  if (reauthPromise) return reauthPromise;
  reauthPromise = (async () => {
    const { url, username, password, authMethod } = useAuthBase.getState();
    if (authMethod === "apiKey" || !url || !username || !password) return null;
    try {
      // The server is saved by the time a silent re-auth runs, so the headers
      // come from the store rather than being passed in.
      const payload = await nativeLogin(
        url,
        username,
        password,
        customHeadersForUrl(url),
      );
      if (payload?.token && payload?.id) {
        useAuthBase.getState().setNavidromeSession({
          token: payload.token,
          userId: payload.id,
          isAdmin: !!payload.isAdmin,
        });
        return payload.token;
      }
      return null;
    } catch (error) {
      if (isTransientLoginFailure(error)) throw error;
      return null;
    } finally {
      reauthPromise = null;
    }
  })();
  return reauthPromise;
};
