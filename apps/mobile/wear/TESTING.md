# Testing the Wear OS companion

No physical watch required — everything below runs against a Wear OS emulator.

---

## Three things that silently break the Data Layer

Each one produces a watch app that installs, launches and looks fine while
receiving nothing at all.

1. **Same package name _and_ same signing certificate.** Play Services only
   bridges the Data Layer between apps matching on both, which is why
   `wear/build.gradle` borrows `:app`'s signing config for both build types. If
   the watch is stuck on "Open Wavio on your phone" while the phone logs
   successful puts, check this first — the two SHA-256 fingerprints must match:

   ```sh
   keytool -list -v -keystore apps/mobile/android/app/debug.keystore \
     -storepass android -alias androiddebugkey | grep SHA256
   ```
2. **The emulator image must include Play Services** — an `android-wear` image,
   _not_ `android-wear-cn`.
3. **The watch APK shares `applicationId` with the phone app**, so installing it
   on the phone _replaces Wavio_. Never run a bare `./gradlew :wear:installDebug`
   with both devices attached; always target a serial (see §3).

---

## 1. Create and pair the emulators

Android Studio → Device Manager → **+** → **Wear OS** → _Wear OS Large Round_ →
download the **API 34 (Wear OS 5), arm64, Google APIs** image → Finish.

Then pair it with a **phone emulator**: Device Manager → ⋮ on the Wear AVD →
**Pair Devices for Wear OS** → pick a phone AVD (create a Pixel API 34+ **Google
Play** image if you don't have one). The assistant does the whole handshake,
companion app included.

A **physical phone** connected over adb works too, with the Google Pixel Watch
app. That app goes on saying it can't find the watch, because it looks for it
over Bluetooth; ignore it if the check at the end of this section passes.

Note both identifiers once they're up — every command below targets one
explicitly. Which emulator grabs `5554` depends on boot order, so identify them
rather than assuming; the watch is the one whose `ro.build.characteristics`
contains `watch`:

```sh
for s in $(adb devices | awk 'NR>1 && $2=="device"{print $1}'); do
  echo "$s  $(adb -s $s emu avd name 2>/dev/null | head -1)  $(adb -s $s shell getprop ro.build.characteristics)"
done
```

Each emulator has **two** identifiers, and they are not interchangeable:

| Identifier | Example          | Used by                              |
| ---------- | ---------------- | ------------------------------------ |
| adb serial | `emulator-5554`  | every `adb -s …` command below       |
| AVD name   | `Pixel_9_API_36` | `expo run:android --device` **only** |

The emulators talk through an adb tunnel, which a restart can lose. The watch
then still gets some state, through Google's cloud, while its taps go nowhere.
Put it back with:

```sh
adb -s <phone-serial> forward tcp:5601 tcp:5601
```

If one side still says it is disconnected, turn airplane mode on and off on the
watch.

Confirm the two are actually bridged before going further:

```sh
adb -s <wear-serial> shell dumpsys activity service WearableService | grep -i "connected\|peer"
```

---

## 2. Build and install the phone app

`android/` is regenerated here, which is what runs `plugins/withWearOS.js`:

```sh
bun run mobile:prebuild:development
```

Verify the plugin did its two jobs — both must print:

```sh
cd apps/mobile
grep -c "include ':wear'"                    android/settings.gradle    # 1
grep    "org.gradle.jvmargs"                 android/gradle.properties  # -Xmx4096m
```

Then install to the paired phone (Metro must stay running). `bun run
mobile:android` can't forward `--device` through `eas env:exec`'s quoted
command, so run it directly:

```sh
cd apps/mobile
eas env:exec --non-interactive development \
  "APP_VARIANT=development DARK_MODE=media bunx expo run:android --device <phone-avd-name>"
```

- `--device` wants the **AVD name**, not the adb serial (see §1).
- `bunx` is not optional: `eas env:exec` runs through `/bin/sh` without
  `node_modules/.bin` on `PATH`, so a bare `expo` fails.

Sanity check that the native module loaded, before touching the watch:

```sh
adb -s <phone-serial> logcat -s ReactNativeJS | grep -i wear
```

`WearBridge.available` being false means autolinking missed
`modules/wear-bridge` — re-run prebuild.

---

## 3. Build and install the watch app

Build the APK, then install it **to an explicit serial** (see hazard 3):

```sh
cd apps/mobile/android
./gradlew :wear:assembleDebug
adb -s <wear-serial> install -r ../wear/build/outputs/apk/debug/wear-debug.apk
adb -s <wear-serial> shell am start -n com.jmercier.wavio.dev/com.jmercier.wavio.wear.MainActivity
```

The first build downloads the Compose and Play Services artifacts; expect a few
minutes. Watch-only rebuilds are just the commands above and take seconds — no
prebuild, no phone rebuild.

### Check the two version codes

The watch's version code is derived from `:app` at configuration time rather
than stamped during prebuild, so it's only observable once both APKs are built
and installed. Both apps share an application id, so ask each device what _it_
installed; the watch must report the phone's code plus 1000000:

```sh
adb -s <phone-serial> shell dumpsys package com.jmercier.wavio.dev | grep versionCode
adb -s <watch-serial> shell dumpsys package com.jmercier.wavio.dev | grep versionCode
```

If the watch reports the _same_ code as the phone, `:wear` didn't pick up the
offset and Play will later reject the pair.

### Release builds (preview)

Closest to what ships, and the only way to judge how fast a cold start is (§5,
D1). Build both from the preview variant: a `production-wear-apk` watch never
pairs with a preview phone, because the package and the key differ.

```sh
bun run mobile:build:android:preview
bun run mobile:build:android:preview-wear
adb -s <phone-serial> install -r tmp/wavio-preview-<version>.apk
adb -s <wear-serial>  install -r tmp/wavio-preview-<version>-wear.apk
```

---

## 4. Logs

Both sides log under the same tag, so one filter covers everything:

```sh
adb -s <phone-serial> logcat -s WavioWear ReactNativeJS   # puts, capability changes, dropped commands
adb -s <wear-serial>  logcat -s WavioWear                 # retained reads, asset decodes, send failures
```

The phone's JS layer logs under `[wear]` in `ReactNativeJS`, and only in
`__DEV__`.

---

## 5. Test protocol

### A. Happy path

| #   | Do                                                                           | Expect                                                                                                    |
| --- | ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| A1  | Start playback on the phone                                                  | Watch shows title, artist, artwork within ~1s                                                             |
| A2  | Watch the progress ring for 30s                                              | Advances smoothly — it is interpolated locally, not polled                                                |
| A3  | Tap play/pause on the watch                                                  | Phone reacts; watch icon flips                                                                            |
| A4  | Tap next / previous                                                          | Phone changes track; watch metadata _and_ artwork follow                                                  |
| A5  | Turn the rotary crown, also after coming back from the queue                 | Scrub preview updates immediately; phone seeks ~350ms after you stop                                      |
| A6  | Swipe up, tap Queue                                                          | Opens centred on the current track, title in green; the crown scrolls it                                  |
| A7  | Tap a queue row                                                              | Phone jumps to that track, watch returns to the player                                                    |
| A7b | Shuffle a playlist, queue a track by hand, then tap a queue row on the watch | The queue, its order, the hand-added track and "Playing from" are unchanged; only the current track moves |
| A8  | Toggle shuffle / cycle repeat                                                | Phone's player screen reflects both; repeat cycles off → all → one                                        |
| A9  | Compare both players on a few covers, one of them very light                 | Same tint behind the cover, darker on the watch when the cover is light; green when there is no cover     |
| A10 | Skip to a track that isn't cached on a slow connection                       | A light sweeps along the progress ring until the music starts; the position doesn't move meanwhile        |

For A7, deliberately test with a **long** queue (300+ tracks, e.g. a large
playlist) and scroll to a row far from the current one. That exercises the
`baseIndex` offset maths — a bug there sends the wrong absolute index and the
phone jumps to the wrong track.

### B. Reconnect and recovery

This is the DataClient retention story; each case must resolve with **no user
action** on the watch.

| #   | Do                                                                                                                | Expect                                               |
| --- | ----------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| B1  | Kill the wear emulator, change tracks on the phone, reboot the emulator, open Wavio                               | Shows the **current** track, not the one from before |
| B2  | `adb -s <wear> shell svc bluetooth disable`, change tracks, re-enable                                             | Watch catches up on its own                          |
| B3  | Force-stop the phone app (`adb -s <phone> shell am force-stop com.jmercier.wavio.dev`) while playing, relaunch it | Watch resynchronises once JS is back                 |
| B4  | Reboot the phone with the watch app open                                                                          | Watch recovers on reconnect                          |
| B5  | Let the watch screen sleep for 10 min while playing, wake it                                                      | Position is _correct_, not 10 minutes behind         |

B5 is specifically testing the `sentAtEpochMs` staleness correction — a retained
state item read on wake is old, and the watch has to add its age back.

### C. Battery and traffic discipline

The point of the design is that a wrist-down watch costs nothing. Verify rather
than assume:

| #   | Do                                         | Expect                                                                        |
| --- | ------------------------------------------ | ----------------------------------------------------------------------------- |
| C1  | Play a track with the watch screen **off** | **Zero** `/wavio/v1/progress` traffic. The watch sends `unsubscribe` on pause |
| C2  | Play a full track with the screen **on**   | Progress messages at ~2/s, no faster                                          |
| C3  | Pause and leave it 60s                     | No repeated state writes — the dedup signature excludes position              |
| C4  | Play 3 tracks from the same album          | Artwork published **once**, not per track (same `artworkKey`)                 |
| C5  | Skip within an already-mirrored queue      | A light index update, not a full queue re-push                                |
| C6  | Run the phone with **no watch paired**     | No puts at all; one capability query at startup                               |

C6 is the regression that matters most for everyone who doesn't own a watch.

### D. Degradation

| #   | Do                                                                                           | Expect                                                                               |
| --- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| D1  | Swipe the phone app away while paused, lock the phone, tap play on the watch                 | Spinner on the play button, then the music starts. The phone screen stays off        |
| D1b | Same, but tap a queue row or next                                                            | That track plays                                                                     |
| D1c | Same, but only open the watch app, without tapping                                           | The phone app is **not** started                                                     |
| D1d | Force-stop the phone app from its system settings, then tap play                             | Either it starts, or "Open Wavio on your phone" shows after 15 s. No hang            |
| D2  | Turn off Bluetooth, tap a control                                                            | "Can't reach your phone" appears                                                     |
| D3  | Sign out / switch servers on the phone                                                       | Watch state and artwork clear; nothing from the old server lingers                   |
| D3a | Sign out on the phone, tap play on the watch; then sign in to an account with an empty queue | "Sign in to Wavio on your phone", then "Nothing playing"                             |
| D3b | Skip forward, then straight back before the new cover loads                                  | The first track's cover is still shown                                               |
| D3c | Play from a server that needs custom headers or single sign-on                               | The cover shows on the watch                                                         |
| D4  | Play a local-library track with no cover art                                                 | Placeholder icon, no crash, no blank title                                           |
| D5  | Start playback, then swipe the phone app away                                                | The music stops, as on the phone alone, and the watch shows Play. Tapping it resumes |
| D6  | Force-stop the phone app, connect Android Auto, start playback **from the car**              | Watch shows the car's track and can control it                                       |

**No usable Wavio on the phone.** The watch sees the same thing whether it isn't
installed, is older than 1.7.0, or comes from the other store:

| #   | Do                                                                | Expect                                                                                                    |
| --- | ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| D8  | Uninstall Wavio from the phone, open the watch app                | "Install or update Wavio on your phone", not "Can't reach your phone"                                     |
| D8b | Tap Open on phone                                                 | The releases page opens on the phone (Play's page for a watch app from Play); the button says to check it |
| D8c | Install Wavio on the phone with the watch app open                | The watch switches to the player by itself, within 15 s                                                   |
| D8d | With Wavio installed, turn Bluetooth off and on with the app open | "Can't reach your phone", then the player. Never the install screen                                       |

D3 is the per-scope isolation rule the rest of the app follows.

D5 and D6 are why the JS half lives in `services/wear/session.ts`, started from
`index.js`, rather than in a component: in both, the process and the JS runtime
are alive but no React surface is mounted. Failing them looks worse than D1 —
the DataItems are retained, so the watch shows a stale track with buttons that
appear live instead of "Open Wavio on your phone".

D1 must also pass on a real phone, more than once, on a **release** build: the
app has 30 seconds from the tap to start playing before Android blocks it, and
debug builds start much slower.

**On Android 15, and only there, D1, D1b and D1d can't start the music by
themselves.** It refuses audio focus to an app that is neither on screen nor
running a foreground service the user started, and a watch message doesn't count
(`HardeningEnforcer: Focus request DENIED` in logcat). Expect this instead:

| #   | Do                                                                | Expect                                                                                                       |
| --- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| D7  | D1 on Android 15                                                  | "Tap to play on your phone" on the watch, a "Tap to play" notification on the phone, which plays when tapped |
| D7b | Same with next or a queue row                                     | The track only changes once the notification is tapped, and it plays                                         |
| D7c | After D7, pause then play from the watch                          | Plays at once, no second notification                                                                        |
| D7d | After the notification shows, start the music some other way      | The notification and the watch message go away                                                               |
| D7e | D1 on Android 15 with Wavio's notifications off                   | "Open Wavio on your phone" on the watch                                                                      |
| D7g | D7 with the phone locked, then Play on the notification           | Plays without unlocking. Tapping the notification itself asks to unlock first                                |
| D7f | Pause in the app, leave it in the background, play from the watch | Plays at once: the player's service is still running                                                         |

To check the plain D1 path on such a phone, lift the restriction, then put it
back:

```sh
adb -s <phone-serial> shell cmd appops set <package> TAKE_AUDIO_FOCUS allow
adb -s <phone-serial> shell cmd appops set <package> TAKE_AUDIO_FOCUS foreground
```

### E. Layout and splash

Play reviews these ([Wear quality rules](https://developer.android.com/docs/quality-guidelines/wear-app-quality)).
Check them on the smallest supported size with the largest font, then reset:

```sh
adb -s <wear-serial> shell wm size 384x384
adb -s <wear-serial> shell settings put system font_scale 1.24
adb -s <wear-serial> shell "wm size reset; settings put system font_scale 1.0"
```

| #   | Do                                         | Expect                                                      |
| --- | ------------------------------------------ | ----------------------------------------------------------- |
| E1  | Open the player, its second page and queue | Nothing clipped by the edge, nothing overlapping            |
| E2  | Start the app cold                         | The launcher icon on black, then the player: no white flash |
| E3  | Swipe right on the queue, then the player  | Back to the player, then the app closes                     |

### F. Language

The watch shows the language picked in Wavio, not the watch's own.

| #   | Do                                                                      | Expect                                                        |
| --- | ----------------------------------------------------------------------- | ------------------------------------------------------------- |
| F1  | Watch in English, change Wavio's language to French with the watch open | The watch app redraws in French within about a second         |
| F2  | Close the watch app, turn the phone's Bluetooth off, open it again      | "Can't reach your phone" in French, from the first frame      |
| F3  | Repeat F1 with Brazilian Portuguese and Chinese                         | Right language: these two have a region in their name         |
| F4  | German, 384x384 and font scale 1.24: do D7 and open the second page     | The message scrolls instead of being cut off                  |
| F5  | F1 with the build installed from Play                                   | Same: Play must not drop the languages the watch isn't set to |

### G. Protocol compatibility

Test a **release** build of both apps at least once before shipping: resource
shrinking and R8 only run there, and a stripped `wavio_phone` capability leaves
the watch on "Can't reach your phone" while every debug build works.

Covered by `__tests__/wearProtocol.test.ts` (`bun run mobile:test`). Manually
confirm one case the unit tests can't reach: install an **older** watch build
against a newer phone build after adding a field, and check that the watch
ignores what it doesn't understand instead of crashing.

---

## 6. Known-unverified

Both `modules/wear-bridge` and `apps/mobile/wear` compile in **debug** and
**release** — `:wear:assembleDebug`, plus the `production-wear` (AAB) and
`production-wear-apk` (sideloadable APK) profiles — with the pinned versions in
`wear/build.gradle`: Compose BOM `2025.02.00`, Wear Compose `1.4.1`,
`play-services-wearable:18.2.0`. Release signing and the version-code offset
are confirmed on both artifacts: each is signed with the EAS upload keystore
rather than the debug one, and carries the phone's remote version code plus
1000000.

Preview **release** builds were run on an emulator pair (Android 16 phone,
Wear OS 5 watch) on 2026-12-28. Passed: A1–A8, A10, B2, C1, C2, D1–D1d, D2, D3,
D5. With the app killed and the phone locked, music started 1 to 1.5 s after the
tap.

The same builds on a real phone the same day (Xiaomi, HyperOS 2, **Android 15**,
Autostart off, emulated watch): A1, A3, A4, A7 and D1c passed, taps landing in
0.2 to 0.4 s. D1 failed on audio focus, before the
fallback of D7 existed. With that restriction lifted,
play and next started the killed app in 2 s with the phone locked, so HyperOS
itself doesn't get in the way.

D7 to D7g passed on that phone on 2026-12-28 and 29. Of 20 cold starts on the
final build (swiped away or force-stopped, phone locked or not), 19 showed the
notification 2 to 4 s after the tap and played within about 1 s of tapping it.
Android let the other one play directly, which is also a pass.

On 2026-12-29 on the same phone, D8 showed the screen once the watch app was
reopened, and D8c switched to the player 3 s after the install. D8b reached the
phone with the right address, but HyperOS doesn't let the Pixel Watch app open a
page from the background, so nothing appeared there.

Later that day, on the next build of both apps: D3a, D8 with the watch app open
(3 s), D8c, D8d and F1 to F4 passed, and so did "previous" as the first tap after a
full close, which starts the song from 0:00. F4 cut off the German queue button at
the largest font. Its label scrolls since, which hasn't been checked on a watch.

An uninstall can take long to reach the watch, or never does on an emulator pair,
and until then it says "Open Wavio on your phone". A phone that never had a Wavio
with watch support isn't affected.

Not run yet: F5, a real watch, a real phone on Android 16 or later, B1, B4, C3–C6,
D3b–D4, D6, and the 10 minute sleep of B5 (a short one passed).
