// Official project DSN. Public by design (it only allows sending events).
export const DEFAULT_SENTRY_DSN =
  "https://fdd67c7590ff4b680308d9dae6640460@o4511401546285056.ingest.de.sentry.io/4511401549758544";

type SentryReportingInput = {
  isDev: boolean;
  // EXPO_PUBLIC_ENV: "development" | "preview" | "production" | unset.
  buildEnv: string | undefined;
  // `extra.sentryEnabled` from app.config.js: true when SENTRY_AUTH_TOKEN was
  // present at build time, so the build also uploads source maps.
  sentryEnabled: unknown;
  // EXPO_PUBLIC_SENTRY_DSN, so forks can report to their own project.
  dsnOverride: string | undefined;
};

// Sentry reports only from builds configured for symbolicated reporting.
// A plain build from source has no source maps and would otherwise send
// unreadable events (under the official release name) to the project behind the
// default DSN.
export function resolveSentryReporting({
  isDev,
  buildEnv,
  sentryEnabled,
  dsnOverride,
}: SentryReportingInput): { enabled: boolean; dsn: string } {
  return {
    enabled: !isDev && buildEnv !== "development" && sentryEnabled === true,
    dsn: dsnOverride?.trim() || DEFAULT_SENTRY_DSN,
  };
}
