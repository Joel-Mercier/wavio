import axios from "axios";
import { normalizeServerUrl } from "@/utils/serverUrl";
import { USER_AGENT } from "@/utils/userAgent";

// The sync server is a third party, not the music server: its own instance, so
// none of the music server's credentials or its sign-out-on-auth-failure ever
// apply to it.
// Every request authenticates on its own. A session cookie a server set earlier
// (gPodder's login.json) breaks oPodSync's login-flow poll, and makes Nextcloud
// demand a CSRF token.
export const gpodderHttp = axios.create({
  timeout: 20_000,
  withCredentials: false,
  headers: {
    "Content-Type": "application/json",
    "User-Agent": USER_AGENT,
  },
});

export class GpodderAuthError extends Error {
  constructor() {
    super("gPodder sync credentials were rejected");
    this.name = "GpodderAuthError";
  }
}

// The URL answers, but not as a sync server: a mistyped address, or a Nextcloud
// without the GPodder Sync app.
export class GpodderNotFoundError extends Error {
  constructor() {
    super("No gPodder sync API at this address");
    this.name = "GpodderNotFoundError";
  }
}

export function httpStatus(error: unknown): number | undefined {
  return axios.isAxiosError(error) ? error.response?.status : undefined;
}

export function rethrowTyped(error: unknown): never {
  const status = httpStatus(error);
  if (status === 401 || status === 403) throw new GpodderAuthError();
  if (status === 404 || status === 405) throw new GpodderNotFoundError();
  throw error;
}

export function normalizeSyncServerUrl(value: string): string {
  const trimmed = normalizeServerUrl(value)
    .replace(/\/index\.php(\/.*)?$/i, "")
    .replace(/\/+$/, "");
  if (!trimmed) return "";
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

// A JSON body answered as HTML (a login page, a proxy's error page) means the
// address isn't a sync API.
export function expectJsonObject(data: unknown): Record<string, unknown> {
  if (data && typeof data === "object" && !Array.isArray(data)) {
    return data as Record<string, unknown>;
  }
  throw new GpodderNotFoundError();
}
