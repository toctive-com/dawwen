#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-only
# Installs an APK on the connected emulator, opens it in Arabic, and waits until the first screen is there,
# with dark icons in the status bar: the emulator uses the light theme.
# Usage: opens-on-android.sh <apk> <application id> <directory for the picture and the log>
set -euo pipefail
apk="$1" id="$2" out="$3"
# A new installation has no session, so the app opens on the sign-in page.
expected='text="تسجيل الدخول"'
mkdir -p "$out"

keep() {
  adb exec-out screencap -p > "$out/screen.png" || true
  adb logcat -d > "$out/log.txt" || true
  adb shell dumpsys window windows > "$out/windows.txt" || true
}
trap keep EXIT

adb install "$apk"
adb shell cmd locale set-app-locales "$id" --locales ar-EG
adb logcat -c
adb shell am start -W -n "$id/.MainActivity"
for _ in {1..30}; do
  # Fails while the screen is still moving.
  if screen="$(adb exec-out uiautomator dump /dev/tty 2> /dev/null)" && grep --quiet --fixed-strings "$expected" <<< "$screen"; then
    sleep 5 # the system draws the bars again after the app asks for it
    adb shell pidof "$id"
    window="$(adb shell dumpsys window windows | grep --after-context 20 "Window{.* $id/")"
    if grep --quiet LIGHT_STATUS_BARS <<< "$window"; then exit 0; fi
    echo "The icons of the status bar are light on a light screen"
    echo "$window"
    exit 1
  fi
  sleep 3
done
echo "The first screen did not show $expected"
echo "${screen:-}"
exit 1
