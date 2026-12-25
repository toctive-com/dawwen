#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-only
# Installs an app on a new simulator, opens it in Arabic, and checks that it is still running after 20 seconds.
# What the screen shows is only in the picture: the simulator has no command that reads the text. Then it runs the
# check of the phone's database (src/sync/check.native.ts), which leaves its file in the app's documents only when
# SQLCipher and PowerSync's SQLite work, and looks at that file: it must not be plain SQLite. The simulator asks before
# it opens a link of the app (dawwen://dev/database), so the check is asked for by a file and a restart of the app, and
# the script waits for the file with the result that the check writes last.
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

documents="$(xcrun simctl get_app_container "$device" "$id" data)/Documents"
mkdir -p "$documents"
rm -f "$documents/dawwen-check.done"
touch "$documents/dawwen-check-request"
xcrun simctl terminate "$device" "$id"
xcrun simctl launch "$device" "$id" -AppleLanguages '(ar-EG)' -AppleLocale ar_EG
# The app takes the request at its start and writes the result of the check last (src/sync/check.native.ts).
for _ in {1..60}; do
  [[ ! -e "$documents/dawwen-check-request" && -s "$documents/dawwen-check.done" ]] && break
  sleep 2
done
if [[ -e "$documents/dawwen-check-request" ]]; then
  echo "The app did not take the request for the check: is this a development or a preview build?"
  exit 1
fi
if [[ ! -s "$documents/dawwen-check.done" ]]; then
  echo "The check of the database did not finish within 2 minutes"
  exit 1
fi
result="$(cat "$documents/dawwen-check.done")"
echo "$result"
if [[ "$result" != 'database-check: ok,'* ]]; then
  exit 1
fi
check="$documents/dawwen-check.db"
if [[ ! -s "$check" ]]; then
  echo "The check passed but left no database"
  exit 1
fi
if head -c 15 "$check" | grep --quiet --fixed-strings 'SQLite format 3'; then
  echo "The database is plain SQLite: SQLCipher is missing"
  exit 1
fi
echo "The database is encrypted ($(wc -c < "$check") bytes)"
xcrun simctl spawn "$device" launchctl list | grep --fixed-strings "$id" | grep --invert-match '^-'
