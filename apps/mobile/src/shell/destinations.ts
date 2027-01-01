// SPDX-License-Identifier: AGPL-3.0-only
// What the app adds to the route registry of packages/core (E4 F4.7): an icon per destination, the screen of each tab and
// the words. The rows themselves, their order and their links come from `destinations()`.
import { type Destination, destinationOf, destinations } from '@dawwen/core/shell';
import type { MessageKey } from '@dawwen/i18n';
import type { IconName } from '@dawwen/ui';

/** Every destination that is shown as a tab, an أنا row or a sidebar row needs one (tested). */
export const DESTINATION_ICONS: Readonly<Record<string, IconName>> = {
  today: 'sun',
  inbox: 'inbox',
  search: 'search',
  workspaces: 'layout-grid',
  people: 'users',
  me: 'user-round',
  settings: 'settings',
};

/**
 * The route of app/(tabs) that holds each tab: its directory, or a group whose screens keep their own paths (أنا holds
 * /people and /settings, which are not under /me; Workspaces holds /w and the projects under /p).
 */
export const TAB_SCREENS: Readonly<Record<string, string>> = {
  today: 'today',
  inbox: 'inbox',
  workspaces: '(w)',
  me: '(me)',
};

export const iconOf = (destination: Destination): IconName =>
  DESTINATION_ICONS[destination.id] ?? 'circle';

/** Message keys live in packages/core as text, because packages/i18n depends on core; i18n checks they exist. */
export const keyOf = (key: string) => key as MessageKey;

export const titleKeyOf = (id: string): MessageKey =>
  keyOf(destinationOf(id)?.title_key ?? 'app.name');

export { destinationOf, destinations };
