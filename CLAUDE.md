# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

Wavio is a React Native / Expo music streaming client for Android (iOS WIP) that talks to multiple server types: OpenSubsonic, Navidrome and Jellyfin. It alos supports a local music library on the device's file system, SMB and WebDAV. Podcast features use the Taddy API. Radio stations are supported via the Radio Browser API.

## Monorepo layout

The repo is a **Bun workspace monorepo** (`workspaces: ["apps/*"]` in the root `package.json`). Two workspaces:

- `apps/mobile/` — the Expo app (everything described under **Architecture** below; all relative paths in this file are rooted here).
- `apps/landing/` — the Astro marketing website (see **Marketing site** below).

Root-level files that govern the whole repo:
- `package.json` — private root; workspace globs, cross-workspace scripts, and `patchedDependencies` (Bun applies patches at install time, so this **must** live at the root, not in `apps/mobile`).
- `bunfig.toml` — pins `linker = "hoisted"` so `node_modules` is flat; RN/Expo tooling (Metro) and `jest-expo`'s `transformIgnorePatterns` assume a hoisted layout, not Bun's isolated/symlinked default.
- `bun.lock` (single root lockfile), `.bun-version`, `patches/`, `.gitignore`.

One `bun install` at the root installs both workspaces. Every patched dep (`expo-audio`, `expo-file-system`, `zod`, `@react-native-community/netinfo`) is declared with an **exact** version in `apps/mobile/package.json`, because `patchedDependencies` keys are exact-version: if the resolved version drifts off the key, Bun applies nothing and **prints no warning** — the app still builds, just silently unpatched. A tilde/caret range is enough to cause this on any lockfile re-resolve, even without selecting the package in `bun update -i`; a hoisted transitive bump can also force it (`expo` depends on `expo-file-system`, so updating `expo` moves it). When bumping one, rename the patch file, update the key, re-pin the exact version, then verify the patch actually landed in `node_modules` rather than trusting a clean install.

## Commands

Package manager is **bun** (see `bun.lock`), though README still references pnpm. Use `bun install` / `bun run <script>`.

Run from the **repo root** (delegate to a workspace via `--cwd`):
- `bun run mobile:start` / `mobile:android` / `mobile:ios` / `mobile:web` — Expo dev client (sets `DARK_MODE=media`)
- `bun run mobile:lint` / `mobile:lint:fix` — Biome check (formatter + linter, replaces ESLint/Prettier)
- `bun run mobile:test` — `jest` (preset `jest-expo`)
- `bun run mobile:typecheck` — `bun check` (Bun ≥ 1.4.3's built-in port of the TypeScript 7 checker; reads `apps/mobile/tsconfig.json`, same diagnostics as `tsc --noEmit`). `typescript` stays a devDependency anyway: Expo CLI refuses to start a TS project without it, and editors use it. TS 7's package exposes no classic compiler API (`require("typescript")` returns only version info), so never add a `.ts` config file or plugin that Expo would transpile through it (`app.config.ts`, `plugins/*.ts`).
- `bun run mobile:prebuild` — regenerate `apps/mobile/android/` and `apps/mobile/ios/`
- `bun run landing:dev` / `landing:build` / `landing:preview` — Astro marketing site

Or run inside a workspace directly: `bun run --cwd apps/mobile <script>`, or `cd apps/mobile && bun run <script>`. Single mobile test: `cd apps/mobile && bunx jest __tests__/queue.store.test.ts`. APK build: `cd apps/mobile && eas build --profile preview --platform android` (profiles in `apps/mobile/eas.json`).

### Environment variables

Secrets are **not** committed to `eas.json`. They live in EAS server-side environment variables, scoped per environment (`development` / `preview` / `production`), created with `eas env:create`. Each `eas.json` build profile sets an `environment` so `eas build` (cloud **or** `--local`) pulls the matching bucket.

Where each var belongs:
- `EXPO_PUBLIC_OPENSUBSONIC_API_VERSION`, `EXPO_PUBLIC_CLIENT_NAME`, `EXPO_PUBLIC_ENV` — non-secret; kept inline in each profile's `env` block in `apps/mobile/eas.json`.
- `EXPO_PUBLIC_TADDY_PODCASTS_API_USER_ID`, `EXPO_PUBLIC_TADDY_PODCASTS_API_KEY`, `EXPO_PUBLIC_TADDY_PODCASTS_API_LANGUAGE`, `EXPO_PUBLIC_TADDY_PODCASTS_API_COUNTRY` — EAS `development` environment only (`sensitive`/`plaintext` visibility; they're `EXPO_PUBLIC_` so they end up in the bundle anyway — `secret` would be misleading). They seed the initial `stores/podcasts.ts` state (and `clearTaddyPodcastsConfig` resets back to them) so podcasts work without manually entering config; values set via the in-app settings override them and persist. Language/country must be valid `Language`/`Country` enum keys (e.g. `FRENCH`/`FRANCE`). Absent in preview/production builds → the app falls back to in-app Taddy config.
- `EXPO_PUBLIC_LASTFM_API_KEY`, `EXPO_PUBLIC_LASTFM_API_SECRET` — Wavio's own Last.fm API account, all three environments (`sensitive`, not `secret`, so `eas build --local` can read them). A build without them can't connect; `hasLastFmCredentials()` (`services/lastFm/config.ts`) gates the settings screen so that fails legibly instead of as an opaque error 10. Only the *write* path needs the secret — every Last.fm read method (`user.*`, `artist.getSimilar`, `track.getInfo`) takes the api key alone and is never signed.

  **Shipping the shared secret is a deliberate, reconsidered decision, not an oversight.** Last.fm has no OAuth2 and signs every write with `md5(params + shared secret)` computed client-side, so a client that scrobbles directly *must* carry it; the only alternatives are a Wavio-operated signing proxy (no such infrastructure, and it would see every user's listening history) or making every user register their own API account. Be clear-eyed about what it costs, because this is **not** the same risk as the Taddy key above — that one is a quota credential, this one is an *identity* credential:
  - Whoever extracts it can sign requests **as Wavio**, including standing up a Last.fm consent screen branded "Wavio" and harvesting session keys (scrobble / love / `track.removeScrobble` on those accounts — not account takeover, but a phishing primitive).
  - If the key is abused, Last.fm suspends it (error 26) and Last.fm breaks for **every Wavio user at once**, recoverable only by shipping a new build with a new key.
  - `EXPO_PUBLIC_` inlines it into the JS bundle, so `strings` on the APK finds it, and the bundle also reaches Sentry as sourcemaps. A native `BuildConfig` field would need `apktool` instead — a speed bump, not a boundary, which is why it isn't worth doing. There is no OTA exposure (no `expo-updates`, no `updates` config in `app.json`).
  - Nothing in Last.fm's ToS requires the secret to be confidential or forbids one account serving a distributed app, so this is a risk decision rather than a compliance one.
- `SENTRY_AUTH_TOKEN` — build-time only (sourcemap upload), **not** `EXPO_PUBLIC_`, so never in the bundle. EAS `preview` + `production` only. Use **`sensitive`, not `secret`**: `secret` values are not readable outside EAS servers, so a local build (`eas build --local`) can't receive them — `sensitive` can.

`EXPO_PUBLIC_*` vars are inlined into the JS bundle at build time; `EXPO_PUBLIC_` values are extractable from a shipped APK, so EAS scoping protects them in git/logs but does not make a client-embedded key truly secret.

The dev-server scripts (`start` / `android` / `ios` / `web` in `apps/mobile/package.json`) are wrapped with `eas env:exec --non-interactive development "…"` because `expo run:android` / `expo start` do **not** pull EAS env vars on their own (only `eas build` does). This injects the Taddy creds for daily dev without a `.env` file — so `.env` stays clean and secrets can't leak into a local `preview`/`production` build (`eas build --local`, which reads both `.env` and EAS). Trade-off: these scripts now require being logged into EAS and online. **Keep secrets out of `.env`**; if you do keep Taddy in a gitignored `.env` for offline convenience, strip it before any local `preview`/`production` build.

The `--non-interactive` flag is **required**, not optional: `eas env:exec`'s default (interactive) mode spawns the command with `stdio: ['inherit', 'pipe', 'pipe']`, piping and reformatting stdout/stderr (with `[stdout]`/`[stderr]` prefixes plus banner lines), which breaks Metro's raw-TTY interactive UI — keypresses like `r` (reload) / `j` (debugger) / `m` (menu) stop working. `--non-interactive` switches it to `stdio: 'inherit'`, a pure passthrough that gives Metro the real TTY and emits no banner noise.

### App variants

The `development`, `preview` and `production` builds install **side by side** on one device. `apps/mobile/app.config.js` is a thin overlay on `app.json` (Expo passes the static config in as `config`): it reads `APP_VARIANT` and, for `development` / `preview` only, suffixes the Android package + iOS bundle id, renames the app and prepends a variant-only scheme. `APP_VARIANT` unset or `production` leaves the identity in `app.json` alone — the Play Store identity (`com.jmercier.wavio`, name "Wavio") is untouched by design, so never add a `production` entry to the `VARIANTS` map. The only other thing it changes is `android.googleServicesFile`, set on every build except `EXPO_PUBLIC_DISTRIBUTION=store` (see **Release notifications**).

| `APP_VARIANT` | package / bundle id | name | schemes |
| --- | --- | --- | --- |
| `development` | `com.jmercier.wavio.dev` | Wavio Dev | `wavio-dev`, `wavio` |
| `preview` | `com.jmercier.wavio.preview` | Wavio Preview | `wavio-preview`, `wavio` |
| unset / `production` | `com.jmercier.wavio` | Wavio | `wavio` |

`wavio` stays registered on every variant because widget and launcher-shortcut deep links hardcode `wavio://`; they resolve unambiguously anyway since both target the app explicitly (`setPackage` / `targetPackage`), and Expo Router derives the path from the URL rather than from a prefix list.

The identity is baked into `android/` at **prebuild** time, not into the JS bundle, so `APP_VARIANT` has to be set on whichever command generates the native project:
- `prebuild:development` / `prebuild:preview` (`bun run mobile:prebuild:development` from the root) wrap `prebuild:github` with it, and `build:android:development` / `build:android:preview` call them. The production scripts still use `prebuild:store` / `prebuild:github` with no variant.
- The dev-server scripts (`start` / `android` / `ios` / `web`) set `APP_VARIANT=development` inline, so `expo run:android` and the dev-client manifest agree with the installed dev build.
- Each `eas.json` profile also sets `APP_VARIANT` in its `env` — and that copy is the authoritative one. Because `apps/mobile/android/` is gitignored, `resolveWorkflowAsync` classifies the project as **managed**, so *every* `eas build` (cloud **and** `--local`) leaves the local `android/` out of the upload and runs its own `expo prebuild` with the profile's `env`. The `prebuild:*` scripts therefore shape only local `expo run:*` builds (and catch plugin errors early); they can't change what a released artifact contains.

`android/` is reused between prebuilds, and Expo renames the package in place when it changes. If a variant switch ever leaves stale classes behind (duplicate-class or missing-`R` Gradle errors), run the prebuild with `--clean`.

Anything generated that embeds the application id must read it from the config, not hardcode it: `plugins/withWidgets.js` derives the Kotlin package, `R` import, broadcast action, receiver names and `MainApplication` import from `config.android.package` (`packageOf` / `forPackage`), and `plugins/withShortcuts.js` already did. Maestro flows declare `appId: com.jmercier.wavio.preview` (see `apps/mobile/maestro/README.md`).

TS path alias: `@/*` → `apps/mobile/` root.

Don't execute prebuild and building the mobile app yourself. Also don't launch the landing dev server youself. Inform the user to do so.

## Architecture

Everything in this section lives in `apps/mobile/`; paths are written relative to it.

### Routing (expo-router, file-based)

`app/` uses route groups:
- `app/(auth)/login.tsx` — unauthenticated flow
- `app/(app)/(tabs)/(home|library|search)/` — three stacked tab groups, each owns its own nested stack (albums, artists, playlists, etc.). Duplicated screens like `settings.tsx` / `servers.tsx` across tab groups are intentional so back-stack stays within the active tab.
- `app/(app)/player.tsx`, `app/(app)/playlists/`, `app/(app)/internet-radio-stations/` — modal / full-screen routes outside the tab bar
- Root `app/_layout.tsx` wires all providers: `QueryClientProvider`, `KeyboardProvider`, `GluestackUIProvider`, `ThemeProvider`, `GestureHandlerRootView`, `BottomSheetModalProvider`, plus online/focus managers (effective connectivity → react-query `onlineManager`, AppState → `focusManager` + a foreground reachability probe) and i18n/zod locale bootstrapping.

### Server backends (multi-protocol)

Three server types are supported, tracked by `ServerType` in `stores/servers.ts`: `navidrome`, `opensubsonic`, `jellyfin`. The active server's type is mirrored on `useAuthBase().serverType` (`stores/auth.ts`).

Each backend has its own service tree mirroring the same API sections:
- `services/openSubsonic/*.ts` — axios calls for Subsonic / OpenSubsonic / Navidrome. `services/openSubsonic/index.ts` exports a shared axios instance (15s `timeout`) whose request interceptor injects `u`, `p`, `v`, `c`, `f=json` from `useAuthBase` and sets `baseURL` from the active server URL. Response interceptor logs out **only** on Subsonic error code 40 (wrong credentials); network errors never log out, so offline mode keeps the session alive.
- `services/jellyfin/*.ts` — axios calls for Jellyfin. `services/jellyfin/index.ts` builds the `Authorization` header (Client/Device/DeviceId/Token via `getDeviceId`). `services/jellyfin/mappers.ts` adapts Jellyfin DTOs to the Subsonic envelope shape so the rest of the app can stay protocol-agnostic. `unsupported.ts` throws for endpoints Jellyfin doesn't expose.
- `services/backend/*.ts` — the unified dispatch layer. Each file (one per API section: browsing, lists, searching, playlists, mediaAnnotation, mediaRetrieval, sharing, bookmarks, users, system, mediaLibraryScanning, internetRadioStations, streaming, capabilities) re-exports functions that pick the right implementation via `dispatch(subsonicFn, jellyfinFn)` from `services/backend/dispatch.ts` (`isJellyfin()` reads `useAuthBase.getState().serverType`). Callers consume Subsonic-shaped responses regardless of backend.
- `hooks/backend/*.ts` — `@tanstack/react-query` hooks wrapping the dispatched services. **Always import from `@/services/backend` and `@/hooks/backend` in app code** — don't call `services/openSubsonic` or `services/jellyfin` directly from screens/components.

When adding an endpoint:
1. Add the Subsonic implementation in `services/openSubsonic/<section>.ts` (types in `services/openSubsonic/types.ts`).
2. Add the Jellyfin implementation in `services/jellyfin/<section>.ts` (or re-export from `unsupported.ts`), mapping the response to the Subsonic envelope shape.
3. Wire both through `services/backend/<section>.ts` using `dispatch(...)`.
4. Expose via `hooks/backend/use<Section>.ts`.

Subsonic error codes are translated via `openSubsonicErrorCodes` using `config/i18n`. Navidrome-specific (non-Subsonic) endpoints live under `hooks/navidrome/` and bypass the dispatch layer.

**Single sign-on (OpenID Connect, issue #252)** is for Navidrome / OpenSubsonic behind an OIDC-aware reverse proxy. The admin guide is `docs/single-sign-on.md`.
- **Session type:** `useAuthBase().authMethod === "oidc"`.
- **Flow:** `services/oidc/` holds discovery (RFC 9728, then OIDC/RFC 8414), the PKCE sign-in (`expo-auth-session`, lazy-required) and the token lifecycle (`session.ts`, plus `refreshScheduler.ts` on a background timer). Tokens live in the global `stores/oidc.ts`, which is excluded from backups.
- **Token delivery:** the access token reaches every transport as an origin-keyed `Authorization: Bearer` via `setSessionBearer` in `services/serverHeaders.ts`. Subsonic URLs then carry only `u`.
- **Navidrome's own JWT** goes only in `X-ND-Authorization`, never in `Authorization`.
- **Failure handling:** a 401 refreshes and replays once. Only `invalid_grant` / `invalid_client` / `unauthorized_client` sign the user out.
- **Casting:** receivers can't send the token, so `sessionCapabilityOverrides` turns `remoteStreamableUrl` off. On Android these sessions cast anyway: the phone relays the stream and adds the token (`services/castRelay.ts`). On iOS casting stays off for them.
- **Navidrome's own plugin SSO (0.66+) is a different thing:** it ends in the browser it started in, so Wavio can't use it yet (navidrome discussion #6862). The login form detects it from `pluginLogins` in `/app/` (`services/navidrome/appConfig.ts`) and points to an API key instead.
- **Test rig:** Keycloak + oauth2-proxy + Caddy in `tmp/oidc-rig` (gitignored).

Podcast services (`services/taddyPodcasts`, `hooks/taddyPodcasts`) follow the same split for the Taddy GraphQL API.
Radio stations services use the Radio Browser API.

### State (zustand + MMKV)

All persisted state is zustand with `react-native-mmkv` as the backing store (`config/storage.ts`). Key stores in `stores/`:
- `auth.ts` — active server credentials (`useAuthBase`, used by the axios interceptor)
- `servers.ts` — saved server list
- `app.ts` — app-wide settings (locale, theme, etc.)
- `queue.ts` — playback queue (tested in `__tests__/queue.store.test.ts`)
- `playlists.ts`, `podcasts.ts`, `radioStations.ts`, `recentPlays.ts`, `recentSearches.ts`, `offline.ts`

`createScopedStorage(scope)` in `config/storage.ts` namespaces storage per server+user; use `getAuthScope(url, username)` to build the scope key so switching servers doesn't bleed state.

`utils/createSelectors.ts` auto-generates typed selector hooks for a store.

**Playlist ↔ artist index** (`services/playlistArtistIndex/`, the artist screen's "Featured in playlists" row). No server can answer "which playlists contain this artist", so on Subsonic / Navidrome / Jellyfin the app keeps a per-scope index (no-backup MMKV) of each playlist's artist ids. Index-backed servers skip it and answer with one live SQL query.
- **Never write to it from code that edits playlists.** It stays correct because it is derived from the server's playlist listing:
  - a playlist is refetched when its `changed|songCount|duration` signature moves, and dropped when it stops being listed;
  - unchanged entries are re-verified after 7 days;
  - smart playlists refresh daily, or at once when their rules change;
  - the backend `getPlaylist` refreshes an already-indexed entry whenever it fetches a playlist, keeping the listing's signature, never the detail's;
  - a refresh fetches at most `MAX_FETCH_PER_REFRESH` playlists, outdated entries first, and skips its cooldown while a backlog remains; a failed fetch backs off from 5 min up to 6 h.
- Forget a scope only through `forgetScopes` in `storage.ts`: it bumps the scope's generation, which drops any refresh or read still running and resets the cooldown.
- A staleness bug is fixed in that logic, not at a mutation site. `__tests__/playlistArtistIndex.imports.test.ts` fails if a new file imports the index.

### Backups

`services/backup.ts` builds the export (`GLOBAL_KEYS` + every scoped store, minus the exclusions listed in `services/backupStoreKeys.ts`). Write files with `writeBackupFile`, which streams compact JSON a chunk at a time through async native writes. Never `JSON.stringify(buildBackup())` on a path that can run during use: on a big library that is a long stall on the JS thread.

**A backup never carries a password, token or API key**, and a restore always ends on the login form:
- **Export:** `sanitizeForBackup` strips `BACKUP_SECRET_FIELDS` (integration keys plus their `isConnected` flags), saved user passwords and custom header values. It also writes `auth` with `isAuthenticated: false`, so a crash before the restore dialog can't open the restored account.
- **Restore:** the same sanitizer runs again on the way in, for older files. Restore also clears every SSO session in `stores/oidc.ts`. `BackupRestoreSection` then logs out and opens `/(auth)/login` directly, never `switchToServer`'s silent path.
- **Adding a credential to a persisted store:** list it in `BACKUP_SECRET_FIELDS`. The drift guard in `__tests__/backup.store-coverage.test.ts` fails otherwise.
- **Android's OS backup** (Google cloud backup and phone-to-phone transfer) stays on at Expo's default `allowBackup=true`, deliberately: it belongs to the platform and the user, and it is how app state follows someone to a new phone. It copies app storage as files, so it carries the raw MMKV file (credentials included) and downloads, and none of the sanitizing above applies to it. Keep things out of it per file with `getNoBackupStorage()` / `Paths.cache`, never by turning it off.

**Automatic backups (issue #262, Android-only for now)** write daily into a SAF folder the user picked, at a time of day they chose (`services/autoBackup.ts`, settings in `stores/app.ts`).
- **Scheduling:** `modules/auto-backup` schedules it with a WorkManager one-shot that re-arms itself each run. `expo-background-task` can't hit a time of day, and exact alarms need a permission Play restricts.
- **Pending flag:** every persisted-store write goes through `setPersistedWriteObserver` in `config/storage.ts`, and the first backed-up write after a backup raises a native `pending` flag. When the flag isn't set, the worker finishes without booting JS. Only a write that changes the stored value counts: zustand's persist re-writes stores with identical values (opening the app does), and counting those made a byte-identical backup every night the app had been opened.
- **When JS does run:** the worker boots the React host if the process is cold and sends `due`. A run that comes due while the app is in the foreground waits until the app is backgrounded.
- **State and retention:** run status lives in `getNoBackupStorage("autoBackup")`, never in a backed-up store, or each run would mark the next one pending. Pruning keeps the `autoBackupKeepCount` setting's worth and only touches `wavio-auto-backup-*.json`.
- **iOS:** the module's `BGProcessingTask` side exists, but the UI is off there, because iOS has no persistable folder grant.

### Playback

`expo-audio` is the audio engine. `services/player.ts` is the registered background service; the queue store drives it. Offline downloads go through `services/offlineDownloadService.ts` + `hooks/useOfflineDownloads.ts` using `expo-file-system`.

**Queue style (issue #351, `services/queueStyle/`)** picks which songs the app adds: Similar, Same artist, Same decade, Eclectic or Smooth path. The settings live in `stores/app.ts`, the sheet in `components/player/QueueStyleSheet.tsx` (opened from the player, the Queue screen and the create sheet).
- **Off is the old behaviour:** endless playback and radio extend with similar songs. `fetchEndlessExtension` reads the style itself, so every caller follows it, and falls back to similar songs when a style runs out.
- **Between songs:** `mixBetween.ts` adds songs for the next transition only, a few seconds into a track, driven by progress ticks (no timers). They are flagged `mixedIn` + `autoQueued`, and an `autoQueued` track never brings in more. The queue store drops the ones still ahead when shuffle is toggled, the settings change or a repeat-all pass starts over; use `insertMixedIn` / `removeUpcomingMixedIn`, never a plain splice. Code that hands the queue over or edits a copy of it wraps that in `holdMixing()` (`hold.ts`), or a song added meanwhile is lost.
- **Never between songs on the jukebox:** anything but an append makes the server reload the playing track.
- **Availability:** `queueStyleSupport` says what this server can do (an unsupported pick plays as Similar), and `queueStyleState` says whether songs are being added right now and, if not, why, including when no two of the listener's songs are left to go between (`transitions.ts`). UI reads both through `hooks/useQueueStyle.ts` and never works it out itself.

**ALAC on Android.** Android has no reliable ALAC decoder (none on Pixels, a broken one on some Qualcomm phones), so `modules/alac-decoder` ships FFmpeg's ALAC decoder (LGPL, prebuilt by `native/build.sh`, like audio-tagger's TagLib) behind Media3's `FfmpegAudioRenderer`. The expo-audio patch builds both players with its `AlacRenderersFactory`, which ranks that renderer ahead of MediaCodec; FFmpeg is built with ALAC only, so every other codec still goes to MediaCodec. ALAC therefore streams, downloads and prefetches untouched on every backend (Jellyfin's raw accept-list includes `m4a|alac`). Its copied Media3 sources must match expo-audio's `androidxMedia3Version`: bump them together (`__tests__/alacDecoder.media3Version.test.ts` fails otherwise; re-sync steps in `modules/alac-decoder/native/README.md`).

**Who owns a download.** Every downloaded track and collection carries a `source` (`stores/offline.ts`), ranked `user` > `rule` > `auto`:
- **`user`:** saved by hand. Absent means `user`.
- **`rule`:** the automatic downloads (liked songs, liked albums, playlists; issue #266), run by `services/offline/autoDownloadService.ts` with its pure logic in `autoDownloadPlan.ts`.
- **`auto`:** the extended-offline library sync.

Each owner only removes its own content, and `stageTracks` hands content to a higher-ranked owner, never back down. The automatic downloads work from the difference between what the enabled rules want and what they hold. Only a fresh listing may release something the server no longer lists; a rule switched off or an item excluded is acted on without one. While the library sync is on, released `rule` content is demoted to `auto` instead of deleted. Removing an automatic download by hand writes an `exclude` override (`autoDownloadOverrides`), or the next sync would fetch it again. Any new store field that holds server ids (like `likedSongIds` and the override keys) must also go through `services/navidromeIdMigration/remap.ts`.

**Background timers.** JS `setTimeout` / `setInterval` stop within seconds of the app leaving the foreground and never fire again until the UI reopens — with audio playing, with or without a car (measured on MIUI; RN pauses timers when the Activity pauses). Anything that must keep running during background playback (network probes and recovery polls, prefetch / download / scrobble / replay backoffs, the play-queue sync debounce, the throttled MMKV and React Query persistence flushes, the jukebox status poll and the remote-output lock-screen pulse) uses `services/backgroundTimer.ts` (`setBackgroundTimeout` / `setBackgroundInterval` / `clearBackgroundTimer` / `backgroundSleep`), driven by a main-thread `Handler` message in `modules/car-auto` and falling back to JS timers on iOS and in tests. Keep plain JS timers for UI-only work (debounced inputs, animations, progress tickers) and for polls that should stop in the background — the reachable-state heartbeat in `services/network.ts` is one on purpose, so an idle backgrounded app never pings the server every 30 s. The unreachable-server recovery poll is on a background timer but gated by `services/recoveryPollGate.ts` (wired from `index.js`): it only runs while the app isn't backgrounded, audio is playing, or a car is connected.

**Transcoded streams can't seek.** A server transcode is served without a seekable length, so `seekTo` re-requests it from an offset (`reloadAt`: Subsonic `timeOffset` / Jellyfin `StartTimeTicks`). JS adds `streamStartOffset` back to every position it reads. `reloadAt` decides from the source it just built, never from the one being replaced: a direct-play stream ignores the offset and starts at 0, so it is seeked instead (issue #273).

The OS media controls read the engine's own clock, which restarts near 0. With an unknown length, media3 also treats the stream as live and publishes position -1. So `syncSessionStreamOffset` tells the native side where the stream starts, **right before every `player.replace`**:
- **Android:** the expo-audio patch's `OffsetStreamPlayer` shows track time and hands session seeks and ±10 s back to JS as `remoteSeek`.
- **iOS:** `MediaController` does the same.

A new `replace` call site that skips the sync leaves the notification on a stale offset.

Realtime playback state for non-React consumers (widget, Android Auto) goes through `hooks/player/playbackSnapshot.ts`: call `getPlaybackSnapshot()` for the current state and `subscribePlaybackStatus(cb)` to observe changes.

**What a radio station is playing (issue #362)** comes from the stream itself: ICY metadata, or ID3 tags in HLS. The expo-audio patch emits it as `streamTitle` when playback reaches it, and `utils/radioStreamTitle.ts` turns it into a song or rejects it (station names, websites, playout ids, iHeart talk and adverts).
- The song lives in `stores/radioNowPlaying.ts` (not persisted), never on the queue track, which is the station and gets saved, favorited and replayed as such. A surface that shows the current track reads it through `withLiveRadioSong` (or `useLiveRadioSong` in React) and subscribes to that store, because the track id doesn't change between songs.
- The artwork stays the station's logo on purpose: no free, reliable source has covers for these titles.
- While casting there is no song: the receiver reads the stream, not the phone.

**Remote outputs** (Subsonic jukebox, UPnP/DLNA renderers, Chromecast) are all `RemoteTarget`s registered from their own service module (`services/jukebox.ts`, `services/upnp.ts`, `services/cast.ts`) via `services/playback/remoteTarget.ts`; `services/playback/targets.ts` imports the three so registration happens even on a headless (Android Auto) boot. `services/player.ts` checks `activeRemoteTarget()` at every transport entry point and the local engine stands down while one is active — never drive `react-native-google-cast` or `modules/upnp-cast` from a component. End-of-track advance and the failed-load policy (hold + notice for user moves, one auto-skip for automatic advances) are shared in `services/playback/remoteAdvance.ts`; `services/playback/streamUri.ts` / `modules/upnp-cast/.../StreamUri.kt` match stream URLs by track id, not text (auth salts differ per URL). The UPnP native module (`modules/upnp-cast`) serialises every SOAP exchange per session and stamps each poll with the load `generation` it describes; `services/upnp.ts` drops reports from earlier generations, which is what keeps a renderer's "old track stopped" from being read as the new one ending. Discovery streams `"device"` events (M-SEARCH on each Wi-Fi/Ethernet `Network`, plus `ssdp:alive` listening under a MulticastLock while the output sheet is open) and probes remembered renderers (`stores/upnp.ts` `seen`) directly. `scripts/mock-upnp-renderer.py --help` lists the real-renderer quirks each fix targets.

**Casting through the phone (issue #297).** A receiver is handed a URL and fetches it itself, which fails for media only this phone can read. In those cases `modules/cast-server` serves the media on the phone's Wi-Fi address while the session lasts.
- **What gets relayed:** `services/castRelay.ts` decides per track.
  - Every index-backed library track (device files, SMB via its loopback bridge, WebDAV with its `Authorization`).
  - Any stream whose server needs headers a receiver can't send (single sign-on bearer, custom headers).
  - A tailnet address, or a certificate only this app trusts.
  - Everything else is still handed over directly, except a library or credentialed track with no relay available: that one is refused, never handed over bare.
  - A direct load that fails before it ever played (Chromecast load error or IDLE/ERROR; UPnP `error`, `refused` with fault 716 "resource not found", or `ERROR_OCCURRED`) is retried once through the relay (`fallBackToRelay`, keyed receiver + server origin). The first load that uses a fallback settles it: playing through the phone keeps it and raises `REMOTE_RELAY_FALLBACK`, anything else drops it. Fallbacks end with the cast session. The address alone can't tell what a receiver reaches (Chromecasts resolve names on Google's DNS), so there is deliberately no URL heuristic for it. Radio is never relayed this way (HLS segments).
  - The output sheet's "Play through this phone" switch relays everything for one receiver (`setAlwaysRelayed`, keyed `owner:deviceId`, no-backup storage). Flipping it reloads the current track only when that changes whether it is relayed.
  - `resolveCastMedia` is synchronous on purpose, because UPnP's load generation has to be bumped in the same tick as the queue move. Certificate trust is cached for that reason, and an unknown host counts as public.
  - Upstream headers are re-sent whenever `serverHeaders` invalidates, so a refreshed SSO token reaches range requests mid-track.
- **Exposure:** the server binds one Wi-Fi/Ethernet address (never cellular or VPN) and only while a session is open. It serves `/<session token>/<key>.<ext>` for registered sources only, and the key is derived from token + track id.
  - The token and port persist in no-backup storage. After a restart, `resumeCastRelay` re-serves the URL a renderer or Cast receiver still holds.
  - A receiver that has fetched nothing at all this session raises `REMOTE_RELAY_UNREACHED` (guest Wi-Fi, client isolation). A UPnP `refused` load never counts as that.
- **Staying awake:** the phone holds a wake lock and a Wi-Fi lock while the receiver plays.
- **Diagnostics:** each request is logged as an `SRV` line in the casting log.
- **Formats:** no transcoding yet, so a receiver that can't decode the file (ALAC on Chromecast, > 48 kHz on Sonos) refuses it.
- **iOS:**
  - The relay is compiled but switched off (`isCastRelayAvailable` is Android-only). iOS suspends an app that serves without playing audio about 30 s after it is backgrounded.
  - `modules/airplay-route` puts AirPlay in the output sheet instead. The phone keeps playing and iOS carries the audio, which works in the background and for every source.

### Connectivity & offline detection

`services/network.ts` is the connectivity singleton (wired once from `index.js` via `initConnectionType`, so it keeps tracking after the UI unmounts while playback continues) and models **two** axes:
- **device online** — NetInfo `isConnected` (`getIsOnline` / `useIsDeviceOnline`).
- **server reachable** — whether the active server answered its last `ping` probe (`probeServer`, which enforces its own short deadline). The device can be online while the server is unreachable (e.g. its LAN IP changed after switching networks).

`getIsEffectivelyOnline()` = device online **AND** server reachable, and is what almost all UI keys off: `useIsOnline()` returns the effective value; use `useIsDeviceOnline()` only to distinguish "no internet" from "server unreachable" (e.g. `OfflineBanner` copy). React Query's `onlineManager` tracks the effective value, so it pauses refetches and serves cache instead of hammering an unreachable server. `probeServer()` runs on app foreground, on a device offline→online transition, on a recovery poll while unreachable (paused by `setRecoveryPollEnabled(false)` while backgrounded, idle and car-less; re-enabling probes at once), on a failed stream, and on cold start / server switch (`resetServerReachable()` clears the previous server's state).

Both states degrade to the same offline experience by default: the session stays alive and cached content / downloads keep working whether the device has no network or the server just stopped answering — the only user-visible difference is the `OfflineBanner` copy ("No connection" vs "Can't reach server"). Auto sign-out on an unreachable server is **opt-in** via `autoSignOutOnServerUnreachable` (`stores/app.ts`, default off, toggle in Settings → Downloads & offline): when enabled, after `DISCONNECT_AFTER_FAILURES` consecutive failed probes (~24s) `services/network.ts` corroborates against neutral internet endpoints and, only if the wider internet is up, calls `useAuthBase.logout()` (clearing credentials + query cache). The failure counter resets on any successful probe or when the device drops offline, so transient blips don't log you out. This auto-detected state is independent of the user-toggled `offlineModeEnabled` (`stores/offline.ts`, which governs downloads).

### Android HTTP stack (HTTP/3, issue #267)

`modules/http-stack` owns React Native's single `OkHttpClientProvider` factory slot, installed from its `HttpStackPackage` at `Application.onCreate`. Every client RN networking, expo-image, `expo/fetch` and the patched expo-audio / expo-file-system build comes from it, so it is the one place to change transport for the whole app. Anything new that needs the app's TLS and routing must use `createClient()` / `getOkHttpClient()` (or `OkHttpClientProvider.getOkHttpClient().newBuilder()` from native code), never `createClientBuilder()`.
- **Contributors:** `modules/ssl-trust` no longer installs a factory. It calls `HttpStack.registerTls(...)` (TOFU trust manager + mTLS key manager) and `addTransportVeto("ssl-trust")`. Other native modules can `addTransportVeto` the same way (`implementation project(':http-stack')`), but only from `Application.onCreate`.
- **Routing:** `TransportRouter`, the last interceptor of every client, sends a request to Cronet (`com.google.net.cronet:cronet-okhttp`) only when the "Use HTTP/3 when available" setting is on, the engine is built, the URL is `https`, it isn't a WebSocket upgrade, and no veto matches. Trusted self-signed and mTLS hosts always stay on OkHttp, because Cronet can't take a custom trust or key manager. A TLS-class Cronet failure pins the host to OkHttp for 5 minutes and replays the request there, so first contact with a self-signed server still raises the usual trust prompt.
- **Cronet path:** the router replays whatever OkHttp would have run after it (interceptors other libraries append, network interceptors, the cookie jar), and Cronet errors are mapped back to the `java.net` exceptions the JS classifiers match. Cronet's own redirect following is off: the router follows each hop under OkHttp's policy (`followRedirects` / `followSslRedirects`, `Authorization` dropped when the origin changes), so the cookie jar sees every hop and each hop is routed again. `CronetInterceptor` polls every 500 ms while it exists, so `CronetLease` only keeps one alive while Cronet responses are open, plus 30 s.
- **Providers:** the platform HttpEngine, else Play Services Cronet, else plain OkHttp. The engine is built with the first client the factory hands out (or when the setting is turned on), not at install, so a process that never makes a request never loads Cronet. Never add `cronet-embedded` (~8 MB) or use the fallback provider.
- **IPv6-only networks (issue #344):** a carrier's DNS64 invents an IPv6 address for a name that only has an A record. For a private address (Tailscale's `100.64.0.0/10`, or a home LAN behind a VPN) that one bypasses the VPN, and OkHttp 4 hangs on it because it tries addresses one at a time. `Nat64Dns`, set on every client, puts the original IPv4 first. Cronet resolves names itself, so the router keeps such hosts on OkHttp. Code that opens its own socket should use `HttpStack.resolve(host)`, as `CertificateInspector` does. Two paths resolve names themselves and aren't covered: `modules/smb` and `react-native-image-colors` (cover tints).
- **Setting:** `http3Enabled` in `stores/app.ts`, default off, toggle in Settings → Downloads & offline. `services/httpTransport.ts` mirrors it to native SharedPreferences, which is what's read at boot, so a cold Android Auto start routes correctly with no JS.
- iOS needs nothing: URLSession uses HTTP/3 on its own when the server advertises it.

### Android Auto / CarPlay

- `modules/car-auto/` — a local Expo Module (registered as `CarAuto`) that ships the media3 `MediaLibraryService` Android Auto binds, `WavioCarBrowserService`. Its session player is `JsProxyPlayer`, which owns no audio: it mirrors expo-audio from what JS pushes and forwards transport commands back. `services/carAuto/bridge.ts` is the JS side (`requireOptionalNativeModule("CarAuto")`).
- **Browsing is lazy.** Nothing is built up front: the car asks for one parent at a time.
  - `services/carAuto/mediaId.ts` is the only place media ids are encoded and parsed. `providers/` builds one listing per id kind from `services/backend` (so every server type works in the car), and `browse.ts` caches listings per auth scope for 5 minutes.
  - Native keeps the answers in `BrowseStore.kt`, persisted so a cold bind has something to show. A stored parent is served at once; if JS hasn't answered it in the last 5 minutes, or since the car connected, it is also re-asked in the background and the host is notified when it changed. A parent that isn't stored waits on JS (`PendingRequests.kt`, 8 s cap).
  - A `null` answer means JS couldn't load the parent: native keeps what it has and asks again on the next open.
  - On a change of account, `session.ts` calls `clearChildren`, which empties `BrowseStore` and its snapshot. Never just invalidate there, or the previous account's listings stay on screen. A load still in flight across that change, or across `clearListings()`, is dropped by `browse.ts`.
  - Offline, `album:` and `playlist:` ids resolve to their download (`providers/index.ts`), because search hits, recents and voice requests name them by server id.
- `services/carAuto/play.ts` resolves a tapped media id to tracks through the same listings. An artist plays its top songs, or its own songs when the server has none. `voice.ts` is play-from-search (an artist hint with no album or title always plays the artist), and `actions.ts` runs list-item actions (favorite, radio, play next, add to queue, shuffle, download). An action returns `changedParents` for listings it patched in place and `staleParents` for ones that must be refetched (a favorite toggle changes who is in the favorites lists).
- `services/carAuto/nowPlaying.ts` mirrors the current track, a window of the queue, playback state, the Now Playing buttons and the car error. There is no position pulse: native extrapolates the position, and JS re-sends it only on a state change or when the real position strays (a seek).
  - The queue window is one played track, the current one and 50 after it, re-sent on every track change and titled with the position ("Queue · 37 of 240"). Android Auto always opens its queue at the first row and has no way to scroll it, so anything kept above the current track pushes it down (issue #325). The rows follow playback while the queue screen is open, but the host reads the title only when that screen opens.
  - Because the window moves on every track change, a queue tap carries the tapped track's id along with its absolute index, and JS trusts the id when the two disagree.
  - A row tap makes native show the tapped row and empty its mirrored queue before JS has resolved anything. So `session.ts` calls `pushAll()` after **every** `play` event, played or not: an unchanged queue window would otherwise never be re-sent.
- **Cover art** goes to the host as `content://` URIs from `CarArtworkProvider.kt`; the host never fetches a server URL itself. A remote cover is fetched on first open through the app's OkHttp client, with the per-origin headers `artwork.ts` pushes. That fetch blocks one of the host's binder threads, so it has a 10 s call timeout and a failed cover isn't retried for 30 s.
- `services/carAuto/carplay.ts` is the iOS counterpart, using `react-native-carplay`. `bridge.ts` is a no-op on iOS. It is built on the same `browse.ts` / `play.ts`. On iOS `session.ts` hydrates first, then registers CarPlay, and rebuilds its root on an account, language, car-settings or back-online change.
- `services/carAuto/session.ts` wires all of the above (browse answers, play / voice / item-action / transport listeners, the playback mirror) and is started from `index.js`, **not** from a React component. Android Auto binds the media service without ever starting an Activity, so the JS runtime can boot with no UI at all — anything wired from a component would never run in that cold case and taps in the car would silently do nothing (issue #144). For the same reason `session.ts` calls `configurePlayback()` itself. Keep car wiring out of the React tree.
- Car work only runs **while a car host is connected**. This covers the top-level prefetch, listing refreshes and following playback progress.
  - `WavioCarBrowserService` sets `CarAutoModule.carConnected` on a car host's `onConnect` and clears it in `onDestroy`. JS reads it through `CarAutoBridge.isCarConnected()` / `onCarConnection`.
  - RN pauses JS timers whenever no Activity is resumed, which is the normal state in a car. While a car is connected, `CarTimerHold.kt` holds a headless JS task (RN's supported fix). JS registers it as `WavioCarSession` in `session.ts`, and it must be registered before `notifyReady()`.
  - The task is not enough on MIUI: timers stayed frozen with it held and audio playing (measured). So car-session waits use `CarAutoBridge.delay(ms)` (= `backgroundSleep`, see **Background timers** under Playback). Never use a bare `setTimeout` / `setInterval` in car code.
  - Debug a release build's car path with `adb shell setprop log.tag.CarAuto D`.
- `ReactHostBoot.kt` starts the React host from the media service when a car host connects or taps with no JS running; `CarAutoModule` parks that tap and replays it when `session.ts` calls `notifyReady()`. Because a cold bind shows listings from the native disk snapshot, `play.ts` must always be able to resolve a media id from the backend rather than only from `browse.ts`'s in-memory cache.
- Android Auto native wiring is generated by `plugins/withAndroidAuto.js` during `expo prebuild` — edit that plugin rather than `android/` directly. `plugins/withCarPlay.js` exists but is **not** registered in `app.json`'s `plugins` array, so the CarPlay entitlement / scene wiring is never applied; register it before relying on CarPlay.

### Wear OS companion

- `apps/mobile/wear/` is the watch app itself — native Kotlin/Compose, a **remote control** only: it plays no audio and never talks to a server. It ships as a separate APK and is added to the Gradle build by `plugins/withWearOS.js` during prebuild. Setup, emulator pairing and the manual test protocol are in `apps/mobile/wear/TESTING.md`.
- `modules/wear-bridge/` is the phone-side local Expo Module (registered as `WearBridge`). State, queue and artwork go out over `DataClient` (retained and replicated by Play Services, so a watch reads them without waking the phone); progress and commands use the fire-and-forget `MessageClient`. JS owns the protocol — `services/wear/protocol.ts` — and hands native ready-made JSON.
- `services/wear/session.ts` mirrors playback to the watch and applies its commands. Like the car session it is started from `index.js`, **not** from a React component, and for a superset of the same reason: a component's lifetime is the mounted React *surface*, so it would be dead during a headless Android Auto boot **and** after the app is swiped away with music still playing. Both leave the watch showing retained DataItems — the wrong track with live-looking buttons. It awaits `hydratePlaybackStores()` before its first publish, or it would overwrite the watch's retained state with an un-hydrated (empty) queue.
- The general rule: anything that has to keep working while the process outlives the UI — car, watch, widget — belongs in `services/`, started from `index.js`, subscribing to stores via `getState()` / `subscribe()` and to playback via `hooks/player/playbackSnapshot`. Never wire it from a component.
- **A watch tap starts a closed app.** `WearCommands.kt` parks the command, boots JS through car-auto's `ReactHostBoot`, and replays it when `session.ts` calls `notifyReady()` (after hydration and `configurePlayback()`).
  - Play Services allowlists the app for 30 s when it delivers a message, which is what allows the background service start and audio focus (measured on Android 16, app killed, screen off). The whole boot has to fit in it. **Android 15 still refuses the audio focus** (measured on a real phone), so once Wavio was swiped away or killed, a tap starts the app but not the music. `WearTapToPlay.kt` then holds the whole command behind a "Tap to play" notification on the phone and the state carries `phoneTap`, which the watch shows as "Tap to play on your phone". Never run a refused command instead of holding it: the player's service would start without the right to resume after a pause.
  - `hello`, `subscribe`, `unsubscribe` and `pause` never start the app: the watch sends the first three by itself.
  - Every tap is answered with a forced state push, even when it changed nothing. The watch shows a spinner until it hears back and "Open Wavio on your phone" after 15 s, so a new command must keep that answer.
- **Watch UI** follows Play's [Wear quality rules](https://developer.android.com/docs/quality-guidelines/wear-app-quality), which are a review gate: 48dp targets, nothing clipped at 192dp with the largest font, a black background and the launcher icon at 48dp as splash. That is why the player is two vertical pages (transport, then shuffle / repeat / queue) and shows the clock only from 220dp up. Check any layout change at `wm size 384x384` with `font_scale 1.24`.
- **No usable phone app** (not installed, older than 1.7.0, or signed differently because it came from the other store) all look the same to the watch: a connected phone that never announced `wavio_phone`. It then shows `PhoneAppScreen`, whose button opens the store the watch app came from. A phone that did announce it once only ever shows as unreachable.
- **Watch language** is the one picked in Wavio, never the watch's own. It travels as `locale` in the state; `AppLanguage.kt` saves it and `MainActivity` applies it before the first frame, then restarts itself when it changes. Two things depend on that: `bundle.language.enableSplit = false` in `wear/build.gradle` (Play would drop every language the watch isn't set to), and one-line messages scroll when a translation doesn't fit.
- **Watch colours** live in `ui/WavioTheme.kt` (the app's emerald). The glow behind the player is the phone player's own tint: `playerTint` (`utils/artworkTint.ts`), sent beside the cover as `tint`. It must keep fading to black.
- **Buffering** (`BufferingSweep.kt`, the phone seek bar's pulse around the ring) travels in the progress messages only, never in the retained state, where a `true` could outlive the stall.
- **Covers** come from the lock-screen artwork mirror (`services/lockScreenArtwork.ts`), so they carry the server's headers and certificate trust. The watch gets a hash (`artworkIdentity`), never the cover URL: the URL holds credentials and the item is retained on the watch.
- **Pairing** needs the same package and the same signing certificate on both sides. `wear/build.gradle` reads `applicationId`, version and signing config from `:app`, so a development or preview watch build pairs only with that variant's phone build.
- The capability in `modules/wear-bridge/.../values/wear.xml` is read by Play Services by name. `raw/wear_bridge_keep.xml` keeps resource shrinking from removing it, which would break discovery in release builds only.

### Release notifications (GitHub builds)

The GitHub APK gets a notification when a new release is published, for free and at any install count: one FCM **topic** message per release, never per-device tokens or a server of ours. The Play build carries none of it, because Play owns its updates: `plugins/withReleasePush.js` excludes `release-push` from autolinking there (so no Firebase SDK ships) and strips the Google Services Gradle plugin a previous GitHub prebuild may have left in the reused `android/`.
- **Native side:** `modules/release-push` does the whole delivery, so neither path boots JS.
  - Where Google Play services exist, the FCM token subscribes to `releases` (`releases_test` on the `.dev` / `.preview` variants). Auto-init is off in the manifest, so no token exists until the setting subscribes, and turning the setting off deletes it.
  - Without Play services, a daily WorkManager job polls GitHub's latest release instead.
  - Both post the notification themselves, only for a version newer than the installed one and not already announced (or shown by the in-app dialog). The dedupe is an exact match, so a `99.0.0` test push never hides a real release.
- **Firebase config:** `apps/mobile/google-services.json` (project `wavio-ee08f`) is committed on purpose: it identifies the project and is not a secret. It lists all three package names, because the Google Services plugin fails a build whose package it doesn't list. `app.config.js` wires it in unless `EXPO_PUBLIC_DISTRIBUTION=store`.
- **JS side:** `services/releasePush.ts` (started from `app/_layout.tsx`) mirrors the `releaseNotificationsEnabled` setting (on by default, Settings → Updates) and the localized notification copy into native SharedPreferences.
  - A tap runs `useAppUpdate`'s manual check, skipping its throttle and any "Later", and opens the usual update dialog. When that check can't show the announced version (offline, rate-limited, GitHub's cache), the releases page opens instead.
  - On Android 13+, `ReleaseNotificationsPrompt` explains once before asking for `POST_NOTIFICATIONS`. Declining turns the setting off. When Android won't show its dialog any more, the system settings open, and allowing notifications there turns the setting on.
- **Sending:** `.github/workflows/release-push.yml` runs on the `released` event (a direct release or a promoted prerelease) and on `published` for prereleases; a full release's own `published` run is skipped, so users get one message. It signs in through the same Workload Identity Federation as `store-status.yml` (the `GCP_SERVICE_ACCOUNT` holds the *Firebase Cloud Messaging API Admin* role on the Firebase project), waits 2 minutes for GitHub's `releases/latest` cache, and posts one data-only message, `{type: "release", version}`, with high priority, a 7-day TTL and a collapse key.
  - A prerelease goes to `releases_test`, and so does a manual run unless told otherwise, so the whole path can be rehearsed without reaching users. A manual run on `releases` must name an existing, published, non-prerelease release: every install trusts the version it announces.
  - New message types must be ignored by older installs: `ReleasePushService` already drops any type it doesn't know.

### Android home-screen widgets

- Native widgets are bundled by `plugins/withWidgets.js` (Kotlin sources injected into `android/` during prebuild). The native module is exposed to JS as `NativeModules.WavioWidget`.
- `services/widget.ts` is the JS-side controller. It subscribes to the queue store and `subscribePlaybackStatus` to push now-playing updates (`updateNowPlaying`, `setIsPlaying`) and recently played items (`updateRecent`) to the widget. Cover art dominant color is computed with `react-native-image-colors`.
- Widget is Android-only; the module is gated on `Platform.OS === "android"` and a non-null `NativeModules.WavioWidget`.

### UI

- Styling: **Uniwind** + Tailwind (`global.css`). Component library is **Gluestack UI v5** (`components/ui/`) — prefer these primitives over raw RN components.
- Lists use `@shopify/flash-list`; `components/DraggableFlashList.tsx` adds reorder.
- Bottom sheets via `@gorhom/bottom-sheet` (provider wired at root).
- i18n: `i18next` + `react-i18next`, locales in `i18n/`, configured in `config/i18n.ts`. Zod error messages follow the selected locale (`z.config(z.locales[locale]())`).
- Icons: `lucide-react-native`, one default import per icon from `lucide-react-native/icons/<kebab-name>`. The root and `lucide-react-native/icons` barrels are blocked by Biome: Metro can't tree-shake them, so either pulls in all ~1750 icons.

### i18n & translations (Crowdin)

Translations are managed through the **Crowdin GitHub integration** (`crowdin.yml` at the repo root), which covers both workspaces: `apps/mobile/i18n/en.json` and `apps/landing/src/i18n/en.json` are the sources, plus `apps/mobile/wear/src/main/res/values/strings.xml` for the watch app. Crowdin watches these files, and pushes translations back as PRs (e.g. the recurring "New Crowdin updates" PRs) that update the per-locale files (`de.json`, `fr.json`, `it.json`, `ru.json`, `zh-CN.json`, …).

**When adding or changing a locale string, only touch `en.json`** (the default/fallback locale), or `values/strings.xml` for the watch. Don't hand-edit the other locale files or the watch's `values-*` folders — Crowdin owns them, and manual edits get overwritten on the next sync. Add the English key/copy, wire it up in code, and let translation happen in Crowdin.

Locale JSON files are **tab-indented** (Crowdin's format), unlike the rest of the codebase. `bun run mobile:lint:fix` (Biome) will convert them to spaces — restore the tabs afterward if it touches them, so Crowdin diffs stay clean.

### Testing

Jest with `jest-expo` preset. Tests live in `apps/mobile/__tests__/`.

## Marketing site (`apps/landing`)

Static [Astro](https://astro.build/) website (Astro 6) for the marketing/landing page, separate from the Expo app and with no shared code.

- Styling is **Tailwind v4** via the `@tailwindcss/vite` plugin (`astro.config.mjs`); global styles in `src/styles/global.css`. Fonts (Inter) are loaded through Astro's `fonts` config (Google provider).
- **i18n**: Astro's built-in i18n, locales `en` (default, unprefixed) + `fr`, configured in `astro.config.mjs`. Translation strings and helpers live in `src/i18n/` (`ui.ts`, `assets.ts`, `utils.ts`); locale-specific screenshots are suffixed `-en` / `-fr` in `src/assets/`.
- Pages in `src/pages/` (`index.astro`, `privacy.astro`), composed from components in `src/components/` (`Home.astro`, `Nav.astro`, `Footer.astro`, `Privacy.astro`) wrapped by `src/layouts/Layout.astro`. Shared constants in `src/consts.ts`.
- Dev/build with `bun run landing:dev` / `landing:build` from the root (output is static, to `apps/landing/dist/`).

## Conventions

- Biome enforces double quotes, 2-space indent. Run `bun run mobile:lint:fix` before committing. Config is split Biome-v2-monorepo style: the **root `biome.json`** holds the shared formatter/linter rules and `vcs.root: "."` (so it reads the root `.gitignore`), and `apps/mobile/biome.json` is a nested config (`"extends": "//"`) that only adds mobile-specific `files.includes` exclusions. `apps/landing` is excluded at the root — the landing site has no Biome config.
- The root config must stay at the repo root: the Biome VS Code extension resolves config per *workspace folder*, and `biome.requireConfiguration` defaults to `false`, so if it finds no config it formats with Biome's built-in defaults (**tabs**) and silently reindents whole files on save. `.vscode/settings.json` sets `biome.requireConfiguration: true` as a backstop. Note VS Code only reads `.vscode/settings.json` from workspace *roots*, so that backstop is inactive if the repo is opened as a nested folder of a larger multi-root workspace.
- Bun applies patches from the root `patches/` during install; check it before upgrading patched deps, and keep the dep version exactly matching the `patchedDependencies` key (see **Monorepo layout** — a mismatch unpatches silently). The Kotlin patches only reach the build because `expo.autolinking.android.buildFromSource` in `apps/mobile/package.json` lists `expo-audio` and `expo-file-system`; without that, prebuilt Maven artifacts are used and the patched sources are ignored.
- Native directories `apps/mobile/android/` and `apps/mobile/ios/` are **gitignored** and generated by `expo prebuild` (CNG) — never edit them, changes are wiped on the next prebuild. All native customization goes through `app.json` config fields, the config plugins in `apps/mobile/plugins/`, or the local Expo modules in `apps/mobile/modules/` (whose own `android/` / `ios/` dirs *are* tracked source). EAS Build runs prebuild itself; after changing `app.json` or a plugin, run `bun run mobile:prebuild` before a local `expo run:*`, and `bunx pod-install` for iOS.
- A new local module's `android/build.gradle` uses `plugins { id 'com.android.library'; id 'expo-module-gradle-plugin' }` (as `modules/cast-server` does), never the legacy `apply from: ExpoModulesCorePlugin.gradle` + `applyKotlinExpoModulesCorePlugin()`. Only the plugin applies Expo's pika compiler plugin. Without it, a module whose function returns a type no earlier module has returned crashes the app at launch, in every build type. The other local modules are still on the legacy form, so the same applies when adding a return type to one of them.
- Don't write comments unless absolutely necessary (complex feature, critical reminder, etc.). Rather aim to make the code self-explanatory.
