import { createBareClient } from "@/services/backend/probe";

const LOOKUP_TIMEOUT_MS = 8000;

/**
 * The bootstrap config Navidrome embeds in its web UI's page, readable without
 * signing in. A JSON document serialized *into* a JS string literal.
 */
export function parseNavidromeAppConfig(
  html: string,
): Record<string, unknown> | null {
  const literal = /__APP_CONFIG__\s*=\s*("(?:[^"\\]|\\.)*")/.exec(html)?.[1];
  if (!literal) return null;
  try {
    const config = JSON.parse(JSON.parse(literal));
    return config && typeof config === "object" ? config : null;
  } catch {
    return null;
  }
}

export async function fetchNavidromeAppConfig(
  client: ReturnType<typeof createBareClient>,
): Promise<Record<string, unknown> | null> {
  const response = await client.get("/app/", {
    responseType: "text",
    transformResponse: [(body: string) => body],
    validateStatus: () => true,
  });
  if (response.status !== 200 || typeof response.data !== "string") return null;
  return parseNavidromeAppConfig(response.data);
}

/**
 * The button labels ("Sign in with X") that SSO plugins add to Navidrome's own
 * login page, since 0.66. Accounts made that way have a password nobody knows,
 * and the flow ends in the browser it started in, so an app can't use it
 * (navidrome discussion #6862).
 */
export async function getNavidromePluginLogins(
  url: string,
  headers?: Record<string, string>,
): Promise<string[]> {
  const config = await fetchNavidromeAppConfig(
    createBareClient(url, LOOKUP_TIMEOUT_MS, headers),
  );
  const logins = config?.pluginLogins;
  if (!Array.isArray(logins)) return [];
  return logins
    .map((login) => login?.label)
    .filter((label): label is string => typeof label === "string" && !!label);
}

export function navidromeCreatePlayerUrl(serverUrl: string): string {
  return `${serverUrl}/app/#/player/create`;
}
