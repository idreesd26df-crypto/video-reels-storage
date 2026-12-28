---
description: Prepare a new release (version bump, changelog, packages)
argument-hint: <new version, e.g. 0.9.2>
---
Prepare release $ARGUMENTS:
1. Bump the version to $ARGUMENTS in `package.json`, `apps/extension/package.json`, `apps/web/package.json`,
   `apps/android/build.sh` (`VERSION`, and `VERSION_CODE` + 1) and `packaging/download.html`.
2. Add a `docs/CHANGELOG.md` entry at the top: what changed for the user, plus any migration and the functions that changed.
3. Run /test-all.
4. Run `scripts/package-release.sh` (pass the APK path if the Android app was rebuilt) and list the files in `release-out/$ARGUMENTS/`.
5. Copy `release-out/$ARGUMENTS/` to `releases/v$ARGUMENTS/` and commit with message "v$ARGUMENTS: <summary>".
6. Print the deploy steps in order (migration, functions by name, web zip, extension/APK). Do not deploy or push without asking me.
