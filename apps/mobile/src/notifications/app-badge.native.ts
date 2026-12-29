// SPDX-License-Identifier: AGPL-3.0-only
// The unread count on the icon of the app, on iOS and Android (F4.3 Behavior 8). iOS shows it only once notifications
// are allowed, which the reminders ask for (T4.3-07); Android shows it where the launcher supports badges. Either way
// the inbox keeps its count, also with notifications turned off ("Edge cases").
import { setBadgeCountAsync } from 'expo-notifications';

/** Sets the number on the app icon; 0 takes it away. The system writes the digits itself, so `badge` is not used. */
export function showUnreadCount(count: number, _badge: string): void {
  // A launcher without badges, or iOS without the permission, answers false or fails: nothing to do about it here.
  setBadgeCountAsync(count).catch(() => undefined);
}
