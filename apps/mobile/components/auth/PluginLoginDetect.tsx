import { useEffect } from "react";
import { useServerLookup } from "@/hooks/useServerLookup";
import { getNavidromePluginLogins } from "@/services/navidrome/appConfig";
import { normalizeServerUrl } from "@/utils/serverUrl";

/**
 * Reports the single sign-on buttons Navidrome plugins add to the login page of
 * the server at `url`. Renders nothing, like SsoAutoDetect.
 */
export default function PluginLoginDetect({
  url,
  headers,
  isTyping,
  onResult,
}: {
  url: string;
  headers?: Record<string, string>;
  isTyping: boolean;
  onResult: (labels: string[]) => void;
}) {
  const labels = useServerLookup(
    normalizeServerUrl(url),
    headers,
    isTyping,
    getNavidromePluginLogins,
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: report each new answer once
  useEffect(() => {
    onResult(labels ?? []);
  }, [labels]);
  return null;
}
