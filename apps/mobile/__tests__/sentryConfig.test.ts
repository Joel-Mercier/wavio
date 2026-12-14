import {
  DEFAULT_SENTRY_DSN,
  resolveSentryReporting,
} from "@/utils/sentryConfig";

const release = {
  isDev: false,
  buildEnv: "production",
  sentryEnabled: true,
  dsnOverride: undefined,
};

describe("resolveSentryReporting", () => {
  it("reports from a release build configured with a Sentry token", () => {
    expect(resolveSentryReporting(release)).toEqual({
      enabled: true,
      dsn: DEFAULT_SENTRY_DSN,
    });
    expect(
      resolveSentryReporting({ ...release, buildEnv: "preview" }).enabled,
    ).toBe(true);
  });

  it("stays silent in __DEV__", () => {
    expect(resolveSentryReporting({ ...release, isDev: true }).enabled).toBe(
      false,
    );
  });

  it("stays silent for a development build env", () => {
    expect(
      resolveSentryReporting({ ...release, buildEnv: "development" }).enabled,
    ).toBe(false);
  });

  it.each([false, undefined, null, "true", 1])(
    "stays silent when the build had no token (sentryEnabled=%p)",
    (sentryEnabled) => {
      expect(
        resolveSentryReporting({
          ...release,
          buildEnv: undefined,
          sentryEnabled,
        }).enabled,
      ).toBe(false);
    },
  );

  it("reports from a token build even when EXPO_PUBLIC_ENV is unset", () => {
    expect(
      resolveSentryReporting({ ...release, buildEnv: undefined }).enabled,
    ).toBe(true);
  });

  it("uses EXPO_PUBLIC_SENTRY_DSN when set, ignoring blank values", () => {
    const own = "https://key@o1.ingest.sentry.io/2";
    expect(
      resolveSentryReporting({ ...release, dsnOverride: ` ${own} ` }).dsn,
    ).toBe(own);
    expect(resolveSentryReporting({ ...release, dsnOverride: "" }).dsn).toBe(
      DEFAULT_SENTRY_DSN,
    );
  });
});
