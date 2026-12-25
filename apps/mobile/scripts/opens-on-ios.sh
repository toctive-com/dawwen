#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-only
# Installs an app on a new simulator, opens it in Arabic, and checks that it is still running after 20 seconds.
# What the screen shows is only in the picture: the simulator has no command that reads the text. Then it opens the
# check of the phone's database (dawwen://dev/database, src/sync/check.native.ts), which leaves its file in the app's
# documents only when SQLCipher and PowerSync's SQLite work, and looks at that file: it must not be plain SQLite.
# Usage: opens-on-ios.sh <app> <bundle id> <device type> <directory for the picture and the log>
set -euo pipefail
app="$1" id="$2" type="$3" out="$4"
mkdir -p "$out"
device="$(xcrun simctl create dawwen "$type")"

keep() {
  xcrun simctl io "$device" screenshot "$out/screen.png" || true
  xcrun simctl spawn "$device" log show --last 5m --style compact --predicate "processImagePath CONTAINS '$(basename "$app")'" > "$out/log.txt" || true
  xcrun simctl delete "$device" || true
}
trap keep EXIT

xcrun simctl bootstatus "$device" -b
xcrun simctl install "$device" "$app"
xcrun simctl launch "$device" "$id" -AppleLanguages '(ar-EG)' -AppleLocale ar_EG
sleep 20
xcrun simctl spawn "$device" launchctl list | grep --fixed-strings "$id" | grep --invert-match '^-'
xcrun simctl io "$device" screenshot "$out/first-screen.png"

xcrun simctl openurl "$device" 'dawwen://dev/database'
# The check takes well below a second; a failed one deletes its file.
sleep 15
check="$(xcrun simctl get_app_container "$device" "$id" data)/Documents/dawwen-check.db"
if [[ ! -s "$check" ]]; then
  echo "The check of the database left no file: it failed (see the picture)"
  exit 1
fi
if head -c 15 "$check" | grep --quiet --fixed-strings 'SQLite format 3'; then
  echo "The database is plain SQLite: SQLCipher is missing"
  exit 1
fi
echo "The database is encrypted ($(wc -c < "$check") bytes)"
xcrun simctl spawn "$device" launchctl list | grep --fixed-strings "$id" | grep --invert-match '^-'
