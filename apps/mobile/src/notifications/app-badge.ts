// SPDX-License-Identifier: AGPL-3.0-only
// The unread count outside the app's own screens, on the web: before the title of the tab, "(3) دوّن" (F4.3 Behavior 8).
// Phones put it on the app icon (app-badge.native.ts).
import { titleWithCount } from '@dawwen/core';

/** "(3) " or "(٩٩+) " before the title, as `titleWithCount` writes it. */
const COUNT_PREFIX = /^\([^()\s]+\) /;

/**
 * Shows the count before the title of the tab; an empty `badge` takes it away. The rest of the title stays as the page
 * has it, so the count never piles up.
 */
export function showUnreadCount(_count: number, badge: string): void {
  if (typeof document === 'undefined') return;
  document.title = titleWithCount(document.title.replace(COUNT_PREFIX, ''), badge);
}
