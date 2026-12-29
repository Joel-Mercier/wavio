---
name: release
description: Cut a new Wavio release end to end — bump the version, sync the remote Android versionCode, write the release notes, build the GitHub APKs (three phone, one watch) and the Play Store AABs (phone, plus watch when the watch app changed), then commit, tag and publish the GitHub release once the user has tested on a device. Use when the user runs /release or asks to create, cut, ship, prepare or publish a new release or version of Wavio.
---

# Release

Cut a Wavio GitHub release. The workflow pauses at **checkpoints** (🛑) for things outside your reach: Crowdin, an interactive EAS prompt, the user's review, and testing on a real phone. At a checkpoint, say exactly what the user has to do, then stop and wait. Never skip one, and never work around one.

Below, `X.Y.Z` is the new version and `PREV` is the latest existing tag (e.g. `v1.4.0`). Run every command from the repo root unless it says otherwise.

## 1. Pick the version

```bash
node -p "require('./apps/mobile/app.json').expo.version"
git fetch --tags --quiet && git tag --list 'v*' --sort=-v:refname | head -1
```

Use `AskUserQuestion` for the new version. Offer these choices, computed from the current version: minor bump (**default, recommended**, e.g. `1.4.0` → `1.5.0`), patch bump, and major bump. "Other" lets the user type their own. Reject anything that isn't `MAJOR.MINOR.PATCH`, or that is not higher than `PREV`.

## 2. Preflight

All of these must pass. If one fails, stop and report it. Don't fix it on your own.

```bash
git rev-parse --abbrev-ref HEAD   # must be: main
git status --porcelain            # must be empty (tmp/ is gitignored)
git pull --ff-only
gh auth status
bunx eas-cli@latest whoami
```

### Build environment

Your shell may not load the user's interactive profile, so it can be missing the Node version and SDK paths the user's terminal has. Run this once, then **start every later shell command with it**: shell state doesn't persist between commands.

```bash
export PATH="$HOME/.nvm/versions/node/v$(cat .nvmrc)/bin:$PATH"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
```

Then check:

| Check | Must hold |
| --- | --- |
| `node -v` | Equals `v` + the contents of `.nvmrc`. Expo prebuild and the local EAS build both use this Node. |
| `$ANDROID_HOME/platforms` | Exists. If it's missing, Gradle fails at once with "SDK location not found". |
| `java -version` | 17 or later, from `JAVA_HOME`. |

The app's own build variables come from the EAS environment named by each profile (`production` for `production-apk*`). The build prints which variables it loaded. That includes `SENTRY_AUTH_TOKEN`, but the `production-apk*` profiles set `SENTRY_DISABLE_AUTO_UPLOAD`, so GitHub APKs never upload sourcemaps.

`apps/mobile/.env` is read too. It must hold no Taddy credentials: those are development-only. Any key it shares with EAS `production` must have the same value. Compare them without printing either value.

Then check whether translations are pending. Crowdin delivers translations as a PR from the `crowdin_translations` branch, titled "New Crowdin updates":

```bash
gh pr list --head crowdin_translations --state open --json number,title,url,updatedAt
LAST=$(git log -1 --format=%H --grep="New Crowdin updates")
git log --oneline "$LAST"..HEAD -- apps/mobile/i18n/en.json apps/landing/src/i18n/en.json apps/mobile/wear/src/main/res/values/strings.xml
```

The watch app has its own strings. Every language in `apps/mobile/i18n/` except `en` must have a `values-*` folder, named the Android way (`fr` → `values-fr-rFR`, `pt-BR` → `values-pt-rBR`):

```bash
ls apps/mobile/i18n/*.json; ls -d apps/mobile/wear/src/main/res/values-*/
```

- If a Crowdin PR is **open**, warn the user and give them its URL.
- If `en.json` or the watch's `strings.xml` changed **after the last Crowdin merge**, warn that those strings have probably not been translated yet.
- If a language has no watch folder, warn that the watch app shows English to people using Wavio in that language.

🛑 **Checkpoint: translations.** If any warning fired, ask the user to look at Crowdin and merge the PR, then wait. Merging it changes `main`, so pull again after. If the user decides to release without the pending translations, note it and continue.

## 3. Bump the version

Set `X.Y.Z` in exactly two places, and nowhere else (`apps/landing` has its own unrelated version):

- `apps/mobile/app.json` → `expo.version`
- `apps/mobile/package.json` → `version`

In `README.md`, between the `<!-- store-status:start -->` / `<!-- store-status:end -->` markers, set the **GitHub releases** row to `X.Y.Z`. Leave the Play Store row alone: a workflow updates it from the real store.

Then regenerate the native project. This also catches config-plugin errors before the long builds:

```bash
bun run mobile:prebuild:github
```

## 4. Sync the Android versionCode

`eas.json` sets `appVersionSource: "remote"`, so the versionCode lives on EAS. The `production-apk*` profiles don't auto-increment it.

```bash
cd apps/mobile && bunx eas-cli@latest build:version:get --platform android
```

Report the current value and propose current + 1.

🛑 **Checkpoint: versionCode.** `build:version:set` is interactive, so you can't answer its prompt. Ask the user to run this command themselves **in a terminal**, then enter the proposed value. A `!` prefix only works in the Claude Code CLI: other clients send it as a chat message, and the command never runs.

```bash
cd apps/mobile && bunx eas-cli@latest build:version:set -p android -e production-apk
```

Once they confirm, run `build:version:get` again and check that it returns the new value.

## 5. Write the release notes

Write two files at the repo root. Follow [RELEASE-NOTES.md](RELEASE-NOTES.md) for how to gather the changes and contributors, and for the format of each:

- `tmp/RELEASE-X.Y.Z.md`: the GitHub release notes.
- `tmp/PLAYSTORE-X.Y.Z.md`: the Play Store "What's new" text, a short pick of the most important items, under the Play Console's character limit for each language. Write it from the GitHub notes once those are done.

If either file already exists, read it first. The user may have started a draft: build on it rather than overwriting it.

🛑 **Checkpoint: notes review.** Give the user both paths, with the character count of each Play Store language, and ask them to review the notes. Apply their edits before going on. An edit to the GitHub notes that changes what matters most may also change the Play Store pick.

## 6. Build the APKs and the AABs

The version bump stays **uncommitted** while you build and test. If a build fails or the device test finds a bug, the fix can then land on `main` before the release commit, never after it. The build scripts read the version from the working tree, so building before the commit is safe.

### Does Play need a new watch app?

The watch app on Play is updated only when it changed: an older one keeps working with a newer phone app, and each upload goes through its own review. A `wear-vX.Y.Z` tag marks each version whose watch AAB was built for Play. Compare with the latest one:

```bash
LASTWEAR=$(git tag --list 'wear-v*' --sort=-v:refname | head -1)
echo "last watch AAB: ${LASTWEAR:-none}"
[ -n "$LASTWEAR" ] && git diff --stat "$LASTWEAR" HEAD -- apps/mobile/wear ':!*.md'
```

Build the watch AAB if there is no such tag, or if the diff lists any file. New translations count. Otherwise skip it. Tell the user which it is and why, and let them override it, for instance when Play asks for an update or when `LASTWEAR` was never uploaded (then compare with the tag before it). The watch **APK** is always built, so every GitHub release is complete.

### Build

Run the builds **in this order, one after another, never in parallel**: they share `apps/mobile/android/`, and the order decides the version codes. Each one is a local EAS build that takes several minutes, so run each in the background with a long timeout, and wait for it to finish before starting the next. Each build runs its own prebuild (`prebuild:github` for the APKs, `prebuild:store` for the AABs). Start the chain with the build environment exports from step 2.

```bash
bun run mobile:build:android:production-apk          # → tmp/wavio-X.Y.Z-arm64-v8a.apk
bun run mobile:build:android:production-apk-armv7    # → tmp/wavio-X.Y.Z-armeabi-v7a.apk
bun run mobile:build:android:production-apk-x86_64   # → tmp/wavio-X.Y.Z-x86_64.apk
bun run mobile:build:android:production-wear-apk     # → tmp/wavio-X.Y.Z-wear.apk
bun run mobile:build:android:production              # → tmp/wavio-X.Y.Z.aab
bun run mobile:build:android:production-wear         # → tmp/wavio-X.Y.Z-wear.aab, only if Play needs it
```

A watch build takes the phone's version name, so the watch app on Play can jump several versions at once. Its versionCode is the phone's current one + 1,000,000, and it doesn't bump the remote value. With step 4's value written `N`:

| Build | versionCode | Goes to |
| --- | --- | --- |
| Phone APKs | `N` | GitHub |
| Watch APK | `N` + 1,000,000 | GitHub |
| Phone AAB | `N` + 1 | Play, phone track |
| Watch AAB, if built | `N` + 1 + 1,000,000 | Play, Wear OS track |

So the watch APK must come before the phone AAB, and the watch AAB after it.

The phone AAB is the Play Store build, so it differs from the APKs:

- **Its versionCode is one higher.** The `production` profile sets `autoIncrement`, so the build bumps the remote versionCode on EAS before building: the AAB gets step 4's value + 1, and the next release's step 4 starts from there. Build it **after every APK**, or the ones after it pick up the bumped value too.
- **It uploads sourcemaps to Sentry.** Unlike the `production-apk*` profiles, `production` doesn't set `SENTRY_DISABLE_AUTO_UPLOAD`, so the build uses `SENTRY_AUTH_TOKEN` from the EAS `production` environment.
- **It is never attached to the GitHub release**, and neither is the watch AAB. Submitting them to the Play Console is outside this skill: give the user the paths along with `tmp/PLAYSTORE-X.Y.Z.md`.

If a build fails, stop and show the end of its output. Don't retry with changed flags, and don't edit `android/`. To find the cause, look for `What went wrong` in the build log; the lines at the very end are a generic wrapper.

Once they are all done, check that every file exists in `tmp/`: four APKs, the phone AAB, and the watch AAB if it was built. Use `aapt2` (the newest `$ANDROID_HOME/build-tools/*/aapt2`) to confirm three things for each phone APK: its `versionName` is `X.Y.Z`, its `versionCode` matches step 4, and its `native-code` is the expected ABI:

```bash
aapt2 dump badging tmp/wavio-X.Y.Z-arm64-v8a.apk | grep -E '^package:|^native-code'
```

For the watch APK, check the same `versionName`, the versionCode from the table, that the package is `com.jmercier.wavio`, and that it is marked as a watch app. It must also be signed with the same certificate as the phone APKs, or the two install fine but never talk to each other. The two digests must match:

```bash
aapt2 dump badging tmp/wavio-X.Y.Z-wear.apk | grep -E "^package:|android.hardware.type.watch"
for f in arm64-v8a wear; do apksigner verify --print-certs tmp/wavio-X.Y.Z-$f.apk | grep 'SHA-256' | head -1; done
```

`apksigner` sits next to `aapt2`.

`aapt2` can't read an AAB directly: its manifest is in protobuf form under `base/`. Repack the manifest and resource table into a throwaway zip, which `aapt2` then reads as a proto APK. Check that the `versionName` is `X.Y.Z` and the `versionCode` is the table's (the phone build's log also prints `Incremented versionCode from N to N+1`). Do this for each AAB. For the phone AAB, also check that it ships all four ABIs (`arm64-v8a`, `armeabi-v7a`, `x86`, `x86_64`):

```bash
D=$(mktemp -d)
unzip -q -j tmp/wavio-X.Y.Z.aab base/manifest/AndroidManifest.xml base/resources.pb -d "$D"
(cd "$D" && zip -q proto.apk AndroidManifest.xml resources.pb)
aapt2 dump badging "$D/proto.apk" | grep '^package:'
unzip -l tmp/wavio-X.Y.Z.aab | grep -oE 'base/lib/[^/]+' | sort -u
rm -rf "$D"
```

The phone AAB's build output should also show `Uploading sourcemaps for release com.jmercier.wavio@X.Y.Z+<versionCode>`. If it doesn't, Sentry will show the Play build's crashes unsymbolicated: tell the user. The watch app has no JavaScript, so its builds print no such line.

🛑 **Checkpoint: device test.** Ask the user to install `tmp/wavio-X.Y.Z-arm64-v8a.apk` on a real device and test it. Wait for an explicit go-ahead.

Ask them to test the watch app with it: `tmp/wavio-X.Y.Z-wear.apk` on a watch, or on a Wear OS emulator paired with that phone (setup and test cases are in `apps/mobile/wear/TESTING.md`). Give both install commands with the device named, because the two apps share a package name and **installing the watch APK on the phone replaces Wavio**:

```bash
adb -s <phone> install -r tmp/wavio-X.Y.Z-arm64-v8a.apk
adb -s <watch> install -r tmp/wavio-X.Y.Z-wear.apk
```

The phone must run the GitHub APK for this: Play re-signs its own build, so the two wouldn't pair. At the least, check that the track shows on the watch, play / pause / next work, and the watch is in the language picked in Wavio. If `apps/mobile/wear`, `apps/mobile/modules/wear-bridge` or `apps/mobile/services/wear` changed since `PREV`, ask for the matching sections of `TESTING.md` too.

**If a build fails or the test finds a bug**, fix it like this:

1. Commit the fix on its own. Stage only the files the fix touches, and leave the version bump in `app.json`, `package.json` and `README.md` unstaged.
2. If the fix is user-visible, add it to `tmp/RELEASE-X.Y.Z.md`.
3. Check again whether Play needs a new watch app: the fix may have changed it. Then redo **every** build, in the same order, and repeat the device test.

The phone AAB already bumped the remote versionCode, so the rebuilt APKs come out one higher than step 4's value. That is harmless, since nothing has been published and codes only need to go up. Read the current value with `build:version:get` before rebuilding and use it as the new `N` in the table.

## 7. Commit, tag and push

This step is public and hard to undo. Before running it, confirm with the user once more.

```bash
git add apps/mobile/app.json apps/mobile/package.json README.md
git commit -m "release X.Y.Z"
git status --porcelain            # must be empty
git tag -a vX.Y.Z -m "Wavio vX.Y.Z"
git tag -a wear-vX.Y.Z -m "Wavio for Wear OS vX.Y.Z"   # only if the watch AAB was built
git push origin main
git push --tags
```

Stage only those three files. The `vX.Y.Z` tag then points at the exact tree the APKs were built from. `git push --tags` alone doesn't move `main`, so push the release commit too.

## 8. Publish the GitHub release

```bash
gh release create vX.Y.Z \
  ./tmp/wavio-X.Y.Z-arm64-v8a.apk \
  ./tmp/wavio-X.Y.Z-armeabi-v7a.apk \
  ./tmp/wavio-X.Y.Z-x86_64.apk \
  ./tmp/wavio-X.Y.Z-wear.apk \
  --title "Wavio vX.Y.Z" \
  --notes-file tmp/RELEASE-X.Y.Z.md \
  --latest
```

## 9. Verify

```bash
gh release view vX.Y.Z
gh release view vX.Y.Z --json assets --jq '.assets[].name'
```

Check the title, the tag, that the release is not a draft or prerelease, that the notes rendered, and that exactly the four APKs are attached (three phone, one watch). Report the release URL.

Publishing the release also triggers the release-push workflow, which notifies GitHub-build installs about two minutes later. A release fires it twice, `published` and `released`, and only the `released` run sends; the other is skipped. Check that the sending run succeeded:

```bash
gh run list --workflow release-push.yml --limit 2 --json databaseId,conclusion,status,createdAt
```

If it failed, show the failing step's log (`gh run view <id> --log-failed`) and tell the user. Don't re-run it before they decide: a run that got as far as the send step may already have notified everyone.

Publishing the release triggers the store-status workflow too, which refreshes the README table on its own. Submitting to the Play Store is a separate flow, outside this skill. Tell the user what goes where:

- `tmp/wavio-X.Y.Z.aab` goes to the phone track, with `tmp/PLAYSTORE-X.Y.Z.md` as its release notes.
- `tmp/wavio-X.Y.Z-wear.aab`, if it was built, goes to the **Wear OS** track, by hand in the Play Console: the release's form-factor selector switches from phone to Wear OS. Its release notes should only mention what changed on the watch. Never add it to the phone release. If the Play listing has no Wear OS track yet, it is added once under Test and release → Advanced settings → Form factors, with watch screenshots. The Wear OS opt-in unlocks after a watch release in a test track. The Play Console's own checklist links to **internal** testing, while Google's packaging guide asks for a **closed** test: start with internal, and promote the same bundle to closed if the opt-in stays locked. Put the phone version it pairs with in the same kind of test first, or testers only see the install screen. If it wasn't built, say that the watch app already on Play stays as it is.

**Phone first, watch second.** When there is a watch AAB, tell the user to publish it only once the phone version is live on Play for everyone: approved, and rolled out to 100%. Until then people could get a watch app whose phone side they can't install yet. Sending the watch release for review earlier is fine, as long as it isn't published before the phone one.

For the very first watch release, also remind them to add this to the Play description, in every listing language: "The Wear OS app requires Wavio 1.7.0 or later on your phone". Versions before that have no watch support.
