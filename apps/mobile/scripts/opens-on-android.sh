#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-only
# Installs an APK on the connected emulator, opens it in Arabic, and waits until the first screen is there,
# with dark icons in the status bar: the emulator uses the light theme. Then it opens the check of the phone's
# database (dawwen://dev/database, src/sync/check.native.ts): SQLCipher and PowerSync's SQLite, without a server.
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

# A new emulator is slow, and Android then may say that another app, such as the launcher, "isn't responding", at any
# time. Its window covers our app, so press Wait and look again. When it is our app, that is a failure.
answered() {
  local button left top right bottom
  button="$(grep --only-matching '<node [^>]*resource-id="android:id/aerr_wait"[^>]*>' <<< "$1")" || return 1
  if grep --quiet 'text="دوّن[^"]*responding' <<< "$1"; then
    echo "Android says that the app is not responding"
    exit 1
  fi
  read -r left top right bottom < <(sed -E 's/.*bounds="\[([0-9]+),([0-9]+)\]\[([0-9]+),([0-9]+)\]".*/\1 \2 \3 \4/' <<< "$button")
  echo "Android says that another app is not responding; pressing Wait"
  adb shell input tap $(((left + right) / 2)) $(((top + bottom) / 2))
  sleep 3
}

adb install "$apk"
adb shell cmd locale set-app-locales "$id" --locales ar-EG
adb logcat -c
adb shell am start -W -n "$id/.MainActivity"
for _ in {1..30}; do
  # Fails while the screen is still moving.
  screen="$(adb exec-out uiautomator dump /dev/tty 2> /dev/null)" || { sleep 3; continue; }
  if answered "$screen"; then continue; fi
  if grep --quiet --fixed-strings "$expected" <<< "$screen"; then
    sleep 5 # the system draws the bars again after the app asks for it
    adb shell pidof "$id"
    window="$(adb shell dumpsys window windows | grep --after-context 20 "Window{.* $id/")"
    if grep --quiet LIGHT_STATUS_BARS <<< "$window"; then
      opened=yes
      break
    fi
    echo "The icons of the status bar are light on a light screen"
    echo "$window"
    exit 1
  fi
  sleep 3
done
if [[ -z "${opened:-}" ]]; then
  echo "The first screen did not show $expected"
  echo "${screen:-}"
  exit 1
fi
adb exec-out screencap -p > "$out/first-screen.png"

adb shell am start -W -a android.intent.action.VIEW -d 'dawwen://dev/database' "$id"
for _ in {1..20}; do
  screen="$(adb exec-out uiautomator dump /dev/tty 2> /dev/null)" || { sleep 3; continue; }
  if answered "$screen"; then continue; fi
  result="$(grep --only-matching 'text="database-check: [^"]*"' <<< "$screen" || true)"
  case "$result" in
    *': ok,'*) echo "$result"; exit 0 ;;
    *': failed,'*) echo "$result"; exit 1 ;;
  esac
  sleep 3
done
echo "The check of the database did not finish"
echo "${screen:-}"
exit 1
