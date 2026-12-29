// SPDX-License-Identifier: AGPL-3.0-only
// What a reminder and a notification may hold (02-architecture §2.8, E4 F4.3). The database checks the same
// (packages/db notify.ts); a device has no constraints and checks these through DEVICE_ROWS (§3.4.2).
import type { Prayer, ReminderRule, ReminderStatus } from './enums.js';

/**
 * A notification kind: `reminder`, `capture_result`, a nudge kind of `nudge_rules`, and so on. The class registry of
 * `packages/notify` (T3.7-14) owns the list; the database only keeps the form, so a new kind needs no migration.
 */
export const NOTIFICATION_KIND_PATTERN = '^[a-z][a-z0-9_]*$';

/** The columns of a reminder that its rule decides about. */
export interface ReminderRuleFields {
  rule: ReminderRule;
  offset_min: number | null;
  anchor: Prayer | null;
}

/**
 * F4.3 Behavior 4: `absolute` fires at `fire_at` and has neither offset nor anchor; `relative_to_due` fires `offset_min`
 * before the due time (none: at `brief_time` on the due day of a day-precision item) and has no anchor; `prayer_anchor`
 * fires `offset_min` after its prayer (negative: before it).
 */
export function reminderRuleHolds({ rule, offset_min, anchor }: ReminderRuleFields): boolean {
  switch (rule) {
    case 'absolute':
      return offset_min === null && anchor === null;
    case 'relative_to_due':
      return anchor === null && (offset_min === null || offset_min >= 0);
    case 'prayer_anchor':
      return anchor !== null && offset_min !== null;
  }
}

/** A snoozed reminder knows until when (F4.3 Behavior 7). */
export const snoozeHolds = (status: ReminderStatus, snoozed_until: string | null): boolean =>
  status !== 'snoozed' || snoozed_until !== null;
