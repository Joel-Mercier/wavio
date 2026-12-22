import { AppState } from "react-native";
import { reauthenticateNavidrome } from "@/services/navidrome/auth";
import {
  getIsEffectivelyOnline,
  subscribeEffectiveOnline,
} from "@/services/network";
import { useAuthBase } from "@/stores/auth";

const MIN_ATTEMPT_INTERVAL_MS = 60_000;

/**
 * Re-acquire Navidrome's native session for a password sign-in that doesn't
 * have one: its /auth/login failed for a transient reason at sign-in, or the
 * session predates the native API. Without it the native-only features stay
 * hidden (sessionCapabilityOverrides), so no `/api` request is ever made and
 * the 401-driven re-auth in services/navidrome/index.ts never gets a chance.
 *
 * Tries at boot, whenever the server becomes reachable and on return to the
 * foreground, at most once a minute. A login the server refused isn't retried
 * until the next sign-in. Wired from index.js so a headless car boot gets it
 * too.
 */
export function startNavidromeNativeRecovery(): () => void {
  let lastAttemptAt = 0;
  let refusedSession: string | null = null;

  const attempt = () => {
    const state = useAuthBase.getState();
    if (
      !state.isAuthenticated ||
      state.serverType !== "navidrome" ||
      state.authMethod !== "password" ||
      state.hasNavidromeNative ||
      !state.password ||
      !getIsEffectivelyOnline()
    )
      return;
    const session = `${state.serverId}\n${state.username}\n${state.signedInAt}`;
    if (session === refusedSession) return;
    const now = Date.now();
    if (now - lastAttemptAt < MIN_ATTEMPT_INTERVAL_MS) return;
    lastAttemptAt = now;
    reauthenticateNavidrome().then(
      (token) => {
        if (!token) refusedSession = session;
      },
      () => {},
    );
  };

  attempt();
  const unsubscribeAuth = useAuthBase.subscribe(attempt);
  const unsubscribeOnline = subscribeEffectiveOnline(attempt);
  const appState = AppState.addEventListener("change", (next) => {
    if (next === "active") attempt();
  });
  return () => {
    unsubscribeAuth();
    unsubscribeOnline();
    appState.remove();
  };
}
