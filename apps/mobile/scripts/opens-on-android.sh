#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-only
# Installs an APK on the connected emulator, opens it in Arabic, and waits until the first screen is there.
# Usage: opens-on-android.sh <apk> <application id> <directory for the picture and the log>
set -euo pipefail
apk="$1" id="$2" out="$3"
expected='text="دوّن"'
mkdir -p "$out"

keep() {
  adb exec-out screencap -p > "$out/screen.png" || true
  adb logcat -d > "$out/log.txt" || true
}
trap keep EXIT

adb install "$apk"
adb shell cmd locale set-app-locales "$id" --locales ar-EG
adb logcat -c
adb shell am start -W -n "$id/.MainActivity"
for _ in {1..30}; do
  # Fails while the screen is still moving.
  if screen="$(adb exec-out uiautomator dump /dev/tty 2> /dev/null)" && grep --quiet --fixed-strings "$expected" <<< "$screen"; then
    adb shell pidof "$id"
    exit 0
  fi
  sleep 3
done
echo "The first screen did not show $expected"
echo "${screen:-}"
exit 1
