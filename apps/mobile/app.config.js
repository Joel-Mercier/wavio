// App variants: dev / preview / production builds installable side by side.
//
// Everything else still lives in app.json — this file only overlays the few
// identity fields that have to differ so Android treats the builds as three
// separate apps. With APP_VARIANT unset (or "production") the identity in
// app.json is left alone, so the Play Store build keeps `com.jmercier.wavio` and
// the name "Wavio" exactly as before.
//
// APP_VARIANT is read at prebuild time (see the prebuild:* scripts in
// package.json and the `env` blocks in eas.json), because the identity it
// changes is baked into android/ and ios/, not into the JS bundle.
const VARIANTS = {
  development: {
    suffix: ".dev",
    name: "Wavio Dev",
    scheme: "wavio-dev",
  },
  preview: {
    suffix: ".preview",
    name: "Wavio Preview",
    scheme: "wavio-preview",
  },
};

// Release notifications (modules/release-push) only exist on the GitHub build:
// Play owns the store build's updates, so it gets no Firebase config and
// FirebaseApp never initializes there. Absent EXPO_PUBLIC_DISTRIBUTION means
// github, as in config/distribution.ts.
const withFirebaseConfig = (config) =>
  process.env.EXPO_PUBLIC_DISTRIBUTION === "store"
    ? config
    : {
        ...config,
        android: {
          ...config.android,
          googleServicesFile: "./google-services.json",
        },
      };

// Only a boolean reaches the app, never the token itself: Sentry reports from a
// build only when SENTRY_AUTH_TOKEN was present at build time, which marks the
// builds made with the project's Sentry setup (see utils/sentryConfig.ts).
const withSentryEnabled = (config) => ({
  ...config,
  extra: {
    ...config.extra,
    sentryEnabled: Boolean(process.env.SENTRY_AUTH_TOKEN),
  },
});

module.exports = ({ config: staticConfig }) => {
  const config = withSentryEnabled(withFirebaseConfig(staticConfig));
  const variant = VARIANTS[process.env.APP_VARIANT ?? ""];
  if (!variant) return config;

  return {
    ...config,
    name: variant.name,
    // The variant scheme goes first so `expo start` / the dev client address
    // this build unambiguously; "wavio" stays registered because widget and
    // launcher-shortcut deep links hardcode `wavio://` (they target the app by
    // package, so three installed variants never disambiguate against each
    // other). Expo Router derives the path from the URL rather than from a
    // prefix list, so the extra scheme costs nothing at runtime.
    //
    // The reverse-DNS scheme is the single-sign-on redirect (RFC 8252 §7.1,
    // services/oidc/redirect.ts), so it follows the package: each variant gets
    // only its own callback, never an app chooser between three installs.
    scheme: [
      variant.scheme,
      ...config.scheme.map((scheme) =>
        scheme === config.android.package
          ? `${config.android.package}${variant.suffix}`
          : scheme,
      ),
    ],
    android: {
      ...config.android,
      package: `${config.android.package}${variant.suffix}`,
    },
    ios: {
      ...config.ios,
      bundleIdentifier: `${config.ios.bundleIdentifier}${variant.suffix}`,
    },
  };
};
