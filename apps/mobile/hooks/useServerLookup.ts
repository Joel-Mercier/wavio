import { useEffect, useState } from "react";

// Long enough that typing a URL doesn't fire a lookup per keystroke.
const LOOKUP_DEBOUNCE_MS = 700;
// A host with a dot or a port — skips lookups for the half-typed "https://mus".
const LOOKS_COMPLETE = /^https?:\/\/[^/\s]+[.:][^/\s]/i;

/**
 * Asks the server whose address is being typed something about itself. Null when
 * the lookup fails or the address isn't complete, undefined while the lookup for
 * the current URL hasn't answered.
 *
 * Custom headers often hold a secret, and a half-typed address can be someone
 * else's server ("music.co" on the way to "music.company.net"): with headers set,
 * the lookup waits until `isTyping` is over.
 */
export function useServerLookup<T>(
  url: string,
  headers: Record<string, string> | undefined,
  isTyping: boolean,
  lookup: (
    url: string,
    headers: Record<string, string> | undefined,
  ) => Promise<T | null>,
): T | null | undefined {
  const [found, setFound] = useState<{ url: string; result: T | null } | null>(
    null,
  );
  const trimmed = url.trim();
  const headersKey = JSON.stringify(headers ?? {});
  const isHeld = isTyping && Object.keys(headers ?? {}).length > 0;

  // biome-ignore lint/correctness/useExhaustiveDependencies: headersKey stands in for headers
  useEffect(() => {
    if (isHeld || !LOOKS_COMPLETE.test(trimmed)) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      lookup(trimmed, headers)
        .catch(() => null)
        .then((result) => {
          if (!cancelled) setFound({ url: trimmed, result });
        });
    }, LOOKUP_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [trimmed, headersKey, isHeld, lookup]);

  if (!LOOKS_COMPLETE.test(trimmed)) return null;
  return found?.url === trimmed ? found.result : undefined;
}
