// SPDX-License-Identifier: AGPL-3.0-only
// The calendar of a workspace in a browser, loaded when it first shows (src/shell/loaded-later.tsx): the layout of
// app/(tabs)/(w) is on the first route of the web app, and the calendar brings @dawwen/core with it. Phones keep it in
// their one bundle: workspace-calendar-loader.native.tsx.
import { loadedLater } from '../shell/loaded-later';
import type { WorkspaceCalendar as Calendar } from './workspace-calendar';

/** Nothing until the calendar is there; then the calendar. */
export const WorkspaceCalendar = loadedLater<Parameters<typeof Calendar>[0]>(() =>
  import('./workspace-calendar').then((part) => part.WorkspaceCalendar),
);
