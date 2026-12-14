import { DarkTheme, ThemeProvider } from "expo-router/react-navigation";
import { isIndexBackedType } from "@/services/backend/serverTraits";
import "@/global.css";
import "@/config/http";
import {
  Inter_300Light,
  Inter_400Regular,
  Inter_700Bold,
  useFonts,
} from "@expo-google-fonts/inter";
import { NavigationBar } from "expo-navigation-bar";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";

import { useEffect, useRef } from "react";
import AppErrorBoundary from "@/components/AppErrorBoundary";
import { PodcastEpisodeActionsProvider } from "@/components/podcasts/PodcastEpisodeActionsProvider";
import { TrackActionsProvider } from "@/components/tracks/TrackActionsProvider";
import { GluestackUIProvider } from "@/components/ui/gluestack-ui-provider";
import "react-native-reanimated";
import { BottomSheetModalProvider } from "@gorhom/bottom-sheet";
import { init as sentryInit, wrap as sentryWrap } from "@sentry/react-native";
import {
  focusManager,
  onlineManager,
  QueryClientProvider,
} from "@tanstack/react-query";
import * as Application from "expo-application";
import Constants from "expo-constants";
import { AppState, type AppStateStatus, Platform } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";
import {
  configureReanimatedLogger,
  ReanimatedLogLevel,
} from "react-native-reanimated";
import { queryClient } from "@/config/queryClient";
import { subscribeQueryPersistence } from "@/config/queryPersister";
import { scrubBreadcrumb, scrubEvent } from "@/services/errorReporting";
import { initHttpTransport } from "@/services/httpTransport";
import {
  getIsEffectivelyOnline,
  initConnectionType,
  probeServerPreferringPrimary,
  subscribeConnectionType,
  subscribeEffectiveOnline,
} from "@/services/network";
import { subscribeCollectionAdoption } from "@/services/offline/collectionAdoption";
import { initOrientation } from "@/services/orientation";
import {
  configurePlayback,
  reevaluateUnstartedSource,
} from "@/services/player";
import { initReleasePush } from "@/services/releasePush";
import { initSentryScope } from "@/services/sentryScope";
import { initSslTrust, refreshSslProxyOnForeground } from "@/services/sslTrust";
import { applyStartupLocale } from "@/services/startupHydration";
import { runStorageScopeMigration } from "@/services/storageScopeMigration";
import { initWidget } from "@/services/widget";
import useApp from "@/stores/app";
import { useAuthBase } from "@/stores/auth";
import { logError } from "@/utils/log";
import { resolveSentryReporting } from "@/utils/sentryConfig";

const sentryReporting = resolveSentryReporting({
  isDev: __DEV__,
  buildEnv: process.env.EXPO_PUBLIC_ENV,
  sentryEnabled: Constants.expoConfig?.extra?.sentryEnabled,
  dsnOverride: process.env.EXPO_PUBLIC_SENTRY_DSN,
});

sentryInit({
  dsn: sentryReporting.dsn,

  // Report from the official preview and production builds, so issues are
  // caught during QA, not only after release. Tagged by `environment` so the
  // two can be filtered apart in Sentry. Builds from source report nothing
  // unless they were built with a SENTRY_AUTH_TOKEN (and, for a fork, their own
  // EXPO_PUBLIC_SENTRY_DSN) — see utils/sentryConfig.ts.
  enabled: sentryReporting.enabled,
  environment: process.env.EXPO_PUBLIC_ENV ?? "development",

  // Tie events to the shipped binary so uploaded source maps / dSYMs resolve
  // stack traces back to readable source.
  //
  // This string has to match, character for character, the release the *upload*
  // side stamps on the artifact bundle — Sentry matches on (release, dist), and
  // a mismatch fails silently as `js_no_source` on every event, with the upload
  // itself looking perfectly healthy. Both the Sentry Android Gradle Plugin and
  // the Xcode build phase default to `<applicationId>@<version>+<build>`, so
  // that is the shape to reproduce here rather than a name of our own choosing.
  // (`wavio@1.3.0` vs the uploaded `com.jmercier.wavio@1.3.0+29` is exactly what
  // left every 1.3.0 event unsymbolicated.)
  //
  // Building it from `applicationId` also gives each app variant its own
  // release, matching the per-variant package ids in app.config.js.
  release: `${Application.applicationId}@${
    Application.nativeApplicationVersion ?? "0.0.0"
  }+${Application.nativeBuildVersion ?? "0"}`,
  dist: Application.nativeBuildVersion ?? undefined,

  // Adds more context data to events (IP address, cookies, user, etc.)
  // For more information, visit: https://docs.sentry.io/platforms/react-native/data-management/data-collected/
  sendDefaultPii: true,

  // Enable structured logs (Sentry.logger.*) for diagnostic, non-Issue state.
  enableLogs: true,

  // Strip credentials Subsonic/Jellyfin/Taddy carry in request URLs and auth
  // headers before any breadcrumb or event leaves the device (sendDefaultPii
  // is on, so without this the password in the Subsonic query string leaks).
  beforeBreadcrumb: (breadcrumb) => scrubBreadcrumb(breadcrumb),
  beforeSend: (event) => scrubEvent(event),

  // Backstop to the reportError classifier: never raise an Issue for transient
  // connectivity failures, nor for a dev bundle served by Metro (a development
  // build whose EXPO_PUBLIC_ENV said otherwise — the dev server's 404 says
  // nothing about the shipped app).
  ignoreErrors: [
    "Network Error",
    "timeout exceeded",
    "Request aborted",
    "AbortError",
    "DebugServerException",
    /ECONNABORTED/,
    /ERR_NETWORK/,
  ],

  // uncomment the line below to enable Spotlight (https://spotlightjs.com)
  // spotlight: __DEV__,
});

// Prevent the splash screen from auto-hiding before asset loading is complete.
SplashScreen.preventAutoHideAsync();

// Move any legacy URL-keyed storage buckets onto the id-based scope. Runs at
// module scope, synchronously, because it has to beat the (app) layout's
// hydration effect — hydrating a scoped store before its keys are renamed would
// read an empty bucket and then persist that emptiness over the real data.
runStorageScopeMigration();

function onAppStateChange(status: AppStateStatus) {
  if (Platform.OS !== "web") {
    focusManager.setFocused(status === "active");
  }
  if (status === "active") {
    // Re-check server reachability on foreground: the network (and thus the
    // server's reachability) may have changed while backgrounded. Prefers the
    // primary route (throttled): foregrounding is one of the few signals that
    // the user might be back on their LAN.
    probeServerPreferringPrimary();
    // The iOS loopback proxy may have been torn down while backgrounded; make
    // sure the cached proxy info is current before streaming resumes.
    void refreshSslProxyOnForeground();
    // Foregrounding also re-walks an index-backed library, but that lives in
    // components/local/LibraryAutoScanController — it needs an authenticated
    // session and a hydrated store, neither of which exists this far up.
  }
}

export default sentryWrap(function RootLayout() {
  const locale = useApp((store) => store.locale);
  // Inter has no CJK glyphs, so forcing it under zh-CN renders Latin in Inter and
  // Chinese in Android's system Noto CJK — a mismatched, uneven mix. Skip loading
  // Inter for zh-CN so the whole UI falls back to the OS system font (Roboto +
  // Noto CJK on Android), which renders Latin and CJK consistently and ships zero
  // extra bytes. font-weight in global.css preserves the type hierarchy.
  const [loaded] = useFonts(
    locale === "zh-CN"
      ? {}
      : {
          Inter_400Regular,
          Inter_300Light,
          Inter_700Bold,
        },
  );

  useEffect(() => {
    if (loaded) {
      SplashScreen.hideAsync();
    }
  }, [loaded]);

  useEffect(() => {
    configureReanimatedLogger({
      level: ReanimatedLogLevel.warn,
      strict: false, // Reanimated runs in strict mode by default
    });
    // Install the custom SSL trust manager before any network request so
    // already-trusted self-signed servers connect on cold start (Android is
    // global; iOS also (re)starts the loopback proxy for trusted upstreams).
    void initSslTrust();
    const unsubscribeHttpTransport = initHttpTransport();
    const unsubscribeReleasePush = initReleasePush();
    // Drive React Query's online state off effective connectivity (device
    // online AND server reachable) so it pauses refetches and serves cache when
    // the server is unreachable, instead of hammering it with failing requests.
    onlineManager.setEventListener((setOnline) => {
      setOnline(getIsEffectivelyOnline());
      return subscribeEffectiveOnline(() =>
        setOnline(getIsEffectivelyOnline()),
      );
    });
    // Continuously persist the query cache to the active (server, user) scope.
    // The initial restore happens in app/(app)/_layout.tsx's scope-change
    // effect, which can also re-restore when switching servers in-app.
    const unsubscribePersist = subscribeQueryPersistence();
    const unsubscribeConnectionType = initConnectionType();
    const unsubscribeSourceRecheck = subscribeConnectionType(
      reevaluateUnstartedSource,
    );
    const unsubscribeSentryScope = initSentryScope();
    const unsubscribeOrientation = initOrientation();
    const unsubscribeCollectionAdoption = subscribeCollectionAdoption();
    const onIdle = () => {
      void configurePlayback().catch((error) => {
        logError("[app] Failed to configure playback", error);
      });
      initWidget();
    };
    const idle =
      typeof requestIdleCallback === "function"
        ? requestIdleCallback(onIdle)
        : (setTimeout(onIdle, 0) as unknown as number);
    const subscription = AppState.addEventListener("change", onAppStateChange);
    return () => {
      if (typeof cancelIdleCallback === "function") {
        cancelIdleCallback(idle);
      } else {
        clearTimeout(idle);
      }
      subscription.remove();
      unsubscribeConnectionType();
      unsubscribeSourceRecheck();
      unsubscribeSentryScope();
      unsubscribeOrientation();
      unsubscribeCollectionAdoption();
      unsubscribePersist();
      unsubscribeHttpTransport();
      unsubscribeReleasePush();
    };
  }, []);

  // Shared with the headless (Android Auto) boot, which has no React tree to
  // apply the saved locale from — see services/startupHydration.ts.
  useEffect(() => {
    applyStartupLocale(locale);
  }, [locale]);

  // Local-library display labels (e.g. "Unknown album") are localized at map
  // time and cached by React Query, so a runtime locale switch wouldn't update
  // them until the cache goes stale. Re-run the local queries on an actual
  // change so the new locale shows immediately. Skips the initial mount and only
  // touches local mode (remote names come from the server, not from i18n).
  const prevLocale = useRef(locale);
  useEffect(() => {
    if (prevLocale.current === locale) return;
    prevLocale.current = locale;
    if (isIndexBackedType(useAuthBase.getState().serverType)) {
      queryClient.invalidateQueries();
    }
  }, [locale]);

  if (!loaded) {
    return null;
  }

  return (
    <QueryClientProvider client={queryClient}>
      <KeyboardProvider>
        <GluestackUIProvider mode="dark">
          <ThemeProvider value={DarkTheme}>
            <GestureHandlerRootView style={{ flex: 1 }}>
              <StatusBar style="light" />
              <NavigationBar style="light" />
              <BottomSheetModalProvider>
                <TrackActionsProvider>
                  <PodcastEpisodeActionsProvider>
                    <AppErrorBoundary variant="fullscreen">
                      <Stack
                        screenOptions={{
                          headerShown: false,
                        }}
                      >
                        <Stack.Screen name="(app)" />
                        <Stack.Screen name="(auth)" />
                        <Stack.Screen name="+not-found" />
                      </Stack>
                    </AppErrorBoundary>
                  </PodcastEpisodeActionsProvider>
                </TrackActionsProvider>
              </BottomSheetModalProvider>
            </GestureHandlerRootView>
          </ThemeProvider>
        </GluestackUIProvider>
      </KeyboardProvider>
    </QueryClientProvider>
  );
});
