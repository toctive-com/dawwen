// SPDX-License-Identifier: AGPL-3.0-only
// Going to Today from a screen above the tabs that only passes through: the start, a link to a place this build does
// not have, a capture link opened cold. The root stack keeps the tabs below every such screen (its anchor, for the item
// screen over Today), so replacing the screen with Today would add a second frame of the tabs, hidden behind the first,
// with everything that the frame shows once: the header, the tab bar, the notice of Safari's storage. Today is reached
// by closing the screens above the tabs that are there; a new one only when there is none, such as signed out.
// No import of the indexes of the packages: the start is on the first route of the web app.
import { router, useFocusEffect } from 'expo-router';

/** To Today, without a second frame of the tabs. */
export function toToday(): void {
  router.dismissTo('/today');
}

/** Goes to Today once the router is ready, while `isReady`, as `<Redirect href="/today" />` would. */
export function useToToday(isReady = true): void {
  useFocusEffect(() => {
    if (isReady) toToday();
  });
}
