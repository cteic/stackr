#!/usr/bin/env bash
# Builds the wallet app as a release Android APK, installs it on the booted
# emulator and runs the Maestro flows in .maestro/screenshots. Named PNG and
# MP4 files end up in $SCREENSHOTS_DIR for the PR screenshots workflow.
#
# Run from the root of the checkout to capture. Takes the flows folder as $1,
# so the base commit runs the head commit's flows.
#
# The build sets no EXPO_PUBLIC_* values, so the app starts on its setup notice
# and makes no network calls to Privy or the link relay.
set -euo pipefail

flows="$(cd "$1" && pwd)"
: "${SCREENSHOTS_DIR:?SCREENSHOTS_DIR must be set}"
mobile="$PWD/apps/mobile"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# Expo SDK 52's Metro config resolves packages such as expo-asset, which only
# expo depends on, from the app folder. Hoisting the Expo packages to the root
# node_modules lets Metro find them. A fully hoisted install would also hoist
# the web app's React and load two copies. pnpm reads the setting from the
# workspace file, so set it there in this throwaway checkout.
printf '\npublicHoistPattern:\n  - "*expo*"\n' >> pnpm-workspace.yaml
pnpm install --frozen-lockfile
pnpm exec turbo run build --filter='@stackr/mobile^...'

cd "$mobile"
CI=1 NODE_OPTIONS="--require $here/tar-default-export.cjs" \
  pnpm exec expo prebuild --platform android --no-install --clean
# The emulator is x86_64, so build only that ABI. Expo's template signs the
# release build with the debug keystore.
(cd android && ./gradlew assembleRelease -PreactNativeArchitectures=x86_64 --no-daemon --console=plain)
# The base side installs over the head side's app. Uninstall first, so a lower
# versionCode or a different signing key never blocks the install.
adb uninstall ie.stackr.wallet > /dev/null 2>&1 || true
adb install android/app/build/outputs/apk/release/app-release.apk
# First-boot work otherwise covers the app with a "not responding" dialog.
# Ask Android to hide those dialogs too; the flows dismiss any that still show.
adb shell settings put global hide_error_dialogs 1 || true
sleep 60

output="$(mktemp -d)"
cd "$SCREENSHOTS_DIR"
# The emulator is slow under software rendering, and a cold start after
# clearState sometimes misses the 60 second wait. Run the flows up to three
# times; every flow saves the same names, so a later pass replaces any files
# an earlier one wrote.
attempt=1
until maestro test --test-output-dir "$output" "$flows"; do
  # Show why: the app's own log and the text on screen when the flow stopped.
  echo "::group::Logcat after failed attempt $attempt"
  # Diagnostics are best effort: none of them may stop the next attempt.
  adb logcat -d -s ReactNativeJS:V ReactNative:V AndroidRuntime:E | tail -n 200 || true
  echo "::endgroup::"
  echo "::group::Screen text after failed attempt $attempt"
  {
    adb shell uiautomator dump /sdcard/window.xml > /dev/null &&
      adb shell cat /sdcard/window.xml | grep -o 'text="[^"]*"' | sort -u | head -n 50
  } || true
  echo "::endgroup::"
  if [ "$attempt" -ge 3 ]; then
    exit 1
  fi
  attempt=$((attempt + 1))
  echo "::warning::Screenshot flows failed. Starting attempt $attempt of 3."
  adb logcat -c || true
done

# Maestro may write named files to the working folder or its output folder.
# Copy only the names the flows ask for, never Maestro's own debug captures.
missing=0
for name in setup-notice backup-intro backup-unprotected-device backup-hold-to-reveal \
  sign-empty-queue backup-flow; do
  ext=png
  [ "$name" = backup-flow ] && ext=mp4
  if [ -f "$SCREENSHOTS_DIR/$name.$ext" ]; then
    continue
  fi
  found="$(find "$output" "$flows" -type f -name "$name.$ext" -print -quit)"
  if [ -z "$found" ]; then
    echo "::error::Maestro did not write $name.$ext"
    missing=1
    continue
  fi
  # Move, so a file left in the flows folder never reaches the next run.
  mv "$found" "$SCREENSHOTS_DIR/$name.$ext"
done
rm -rf "$output"
exit "$missing"
