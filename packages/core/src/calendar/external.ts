// SPDX-License-Identifier: AGPL-3.0-only
// What holds for the rows of connected external calendars (02-architecture §2.10, E4 F4.6), on a device and in Postgres.
// Pure, so that the device rows of `sync/rows.ts` and the calendar commands share it without importing each other.
import type { CalendarSyncDirection } from '../enums.js';

/** The longest calendar name that Dawwen keeps, in characters: providers allow long names, a list shows one line. */
export const CALENDAR_NAME_MAX = 255;

/** The columns of a `calendars` row that its CHECK reads. */
export interface CalendarFields {
  is_dawwen_target: boolean;
  sync_direction: CalendarSyncDirection;
}

/**
 * D-068: the "Dawwen" calendar, the one calendar of an account that plan blocks go to, is always written to. Another
 * calendar is written to only when the owner opted it in (D-081). The CHECK `calendars_dawwen_target_check` says the same.
 */
export const calendarHolds = (row: CalendarFields): boolean =>
  !row.is_dawwen_target || row.sync_direction === 'read_write';
