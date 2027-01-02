# Writing the release notes

Before writing, read the previous notes (`tmp/RELEASE-*.md`, newest first) and the last published release (`gh release view PREV --json body --jq .body`). Match their tone, structure and level of detail.

## Gather

```bash
REPO=$(gh repo view --json nameWithOwner --jq .nameWithOwner)
OWNER=$(gh repo view --json owner --jq .owner.login)
SINCE=$(git log -1 --format=%cI PREV)

git log --no-merges --format='%h %s%n%b' PREV..HEAD
gh pr list --state merged --search "merged:>=$SINCE" --limit 200 --json number,title,author,url
```

- **Issues:** collect every `#NNN` mentioned in the commits and PRs. Run `gh issue view NNN --json title,author,url` on each one to get its title and who opened it.
- **Contributors:**
  - External PR authors, i.e. anyone other than `$OWNER` and bots (`*[bot]`, `app/*`, Crowdin, Dependabot, Renovate). They are credited first.
  - The people who opened the issues this release fixes or implements. Group each person's issues on one line.
  - The Crowdin translators, credited as a group. List the languages from `apps/mobile/i18n/*.json`.

Skip noise:
- chore commits (Crowdin badge refreshes, lockfile churn)
- reverts that cancel each other out
- internal refactors with no user-visible effect, unless they produce a measurable gain (performance, size). In that case, describe the gain.

## Write

Write for **users**, not developers. Say what changed for them and why it matters. Don't name files, functions or stores. Put the feature name in **bold** in each bullet. Link issues and PRs as `[#NNN](https://github.com/$REPO/issues/NNN)` (or `/pull/NNN`). Expand `$REPO` to the real value: the file must contain literal URLs.

Nest related bullets under a short heading bullet (for example "Smart playlists:" or "Local, SMB and WebDAV libraries:"), as the previous notes do. Changes to the watch app go under a "Wear OS:" one.

## Format

```markdown
## What's changed

### Features
- ...

### Improvements
- ...

### Fixes
- Fixed ...

## Contributors

Thanks to **@external-pr-author** for ... ([#NNN](...)) — and to everyone whose issues shaped this release:

- @handle — what their issues led to ([#NNN](...), [#MMM](...))
- The [Crowdin](https://crowdin.com/project/wavio) translators, for keeping <languages> up to date across the app and the website

Want to help? Translations are open on [Crowdin](https://crowdin.com/project/wavio), and the development setup is documented in the [README](https://github.com/$REPO#development).

## Install

<Copy this section from the previous notes. Change only the version in the filenames, and list exactly the four APKs this release attaches: arm64-v8a (64-bit phones; the one to try first), armeabi-v7a (32-bit), x86_64 (Chromebooks, FydeOS, Android-x86 tablets), and wear (the watch app: installed on the watch, never on the phone, and it only works with the APK build of Wavio, not the Play Store one). Notes before the first watch release list three: add the fourth. Keep the Play Store recommendation, the Sentry notice and the README link.>
```

Leave out any section that would be empty. If there were no external PRs, drop the "Thanks to …" sentence and start the contributors section with the issue reporters.

# Writing the Play Store changelog

`tmp/PLAYSTORE-X.Y.Z.md` is pasted as-is into the Play Console's release notes field. Before writing, read the previous one (`tmp/PLAYSTORE-*.md`, newest first) and match it.

## Pick

The Play Console allows **500 characters per language**. Pick the items that matter most to users, in this order:

1. Headline features: the bold top-level bullets of the GitHub notes that the most people will notice.
2. Big improvements (performance, playback reliability) and new languages.
3. Fixes only when they were widespread or severe.

Leave out contributor credits, issue and PR links, and anything that only applies to the GitHub build (release notifications, the APK variants, Sentry in source builds). Merge related small items into one line rather than dropping them all ("Polish and Brazilian Portuguese").

## Format

One `<lang>` block per Play Store listing language, using the same languages as the previous file (currently `en-US` and `fr-FR`). Each block is a list of `•` lines, one short item per line, with no Markdown, links or emoji: the Play Store shows plain text.

```
<en-US>
• Android Auto rebuilt: faster browsing, search, voice play, more buttons
• Audiobookshelf audiobook support
</en-US>
<fr-FR>
• Android Auto repensé : navigation rapide, recherche, voix, boutons
• Prise en charge des livres audio Audiobookshelf
</fr-FR>
```

Translate each block in full; don't leave English lines in another language's block. French uses a space before `:`.

## Check the length

Count each block's content (between its tags, without the surrounding newlines) in characters, not bytes. Every block must be at most 500 characters. Translations usually run longer than English, so check every language. Aim a little under the limit to leave room for the user's edits.

```bash
for l in en-US fr-FR; do
  printf '%s: ' "$l"
  awk "/<$l>/{f=1;next}/<\/$l>/{f=0}f" tmp/PLAYSTORE-X.Y.Z.md | perl -CS -0777 -ne 'chomp; print length($_), "\n"'
done
```

If a block is over, drop the least important item or shorten lines, in every language, so the blocks list the same items.
