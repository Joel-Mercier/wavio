import { useServerLookup } from "@/hooks/useServerLookup";
import { hostnameFromUrl } from "@/modules/ssl-trust";
import { discoverProtectedResource } from "@/services/oidc/discovery";

async function findIssuerHost(
  url: string,
  headers: Record<string, string> | undefined,
): Promise<string | null> {
  const resource = await discoverProtectedResource(url, headers);
  return resource
    ? hostnameFromUrl(resource.authorizationServers[0]) || null
    : null;
}

/**
 * The host of the identity provider `url`'s proxy publishes (RFC 9728), or
 * null when it publishes none — the common case, a server not behind single
 * sign-on. Undefined while the lookup for the current URL hasn't answered.
 */
export function useSsoDiscovery(
  url: string,
  headers: Record<string, string> | undefined,
  isTyping: boolean,
): string | null | undefined {
  return useServerLookup(url, headers, isTyping, findIssuerHost);
}
