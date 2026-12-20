#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-only
# Installs an app on a new simulator, opens it in Arabic, and checks that it is still running after 20 seconds.
# What the screen shows is only in the picture: the simulator has no command that reads the text.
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
