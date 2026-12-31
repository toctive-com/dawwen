// SPDX-License-Identifier: AGPL-3.0-only
// The reminder flag of F2.3 (E4 F4.3 "AI", 03-ai §5.3 rule 4, E2 F2.3 Behavior 6; T4.3-03): what `extract.items` says
// about «فكرني …» and the reminder that filing (T2.3-06) creates from it with `reminder.create`. The model gives lexical
// facts only; F2.4 resolves the point and this file picks the rule. Pure.
//
// The contract, per extracted item:
// - `remind_at` (a `WhenPoint` with role `remind`) and its F2.4 `Resolution`:
//   - a prayer part of the day without a clock time («فكرني بعد المغرب») → `prayer_anchor` with the F5.6 default
//     offset (`anchorForPart`), on the resolved day;
//   - an instant → `absolute` at it; when F2.4 found it ambiguous, at the **earliest** reading (F2.3 Behavior 6:
//     the notification asks the question, answering moves the reminder);
//   - a day without a time («فكرني الخميس») → `absolute` at `brief_time` that day; a range → its start;
//   - a recurrence or a fuzzy time → `ask` (F2.9 «أفكرك إمتى؟»), no reminder.
// - `remind_before_due_min` («فكرني قبلها بساعة» → 60) → `relative_to_due` with that offset. Bare «فكرني» is
//   `remind_before_due_min: 0`: at the due time, or at `brief_time` on the due day of a day-precision item.
// - Both: `remind_at` wins (it names the time). Neither: no reminder intent.
// - `relative_to_due` on an item without a due → `ask`.
import type { Prayer, ReminderRule } from '../enums.js';
import {
  anchorForPart,
  anchorToColumns,
  anchorToInstant,
  type PrayerBuffers,
} from '../time/anchor.js';
import type { ResolvedValue, Resolution } from '../time/resolution.js';
import type { WhenPoint } from '../time/when-spec.js';
import { parseIsoDate } from '../time/zone.js';
import {
  anchorDayOf,
  MAX_REMINDER_LEAD_MIN,
  type ReminderClock,
  type ReminderItem,
  wallTimeOn,
} from './rules.js';

/** The reminder fields of one item of `ExtractResult` v2 (03-ai §5.3), with the F2.4 resolution of `remind_at`. */
export interface ReminderIntent {
  remind_at: { point: WhenPoint; resolution: Resolution } | null;
  remind_before_due_min: number | null;
}

/** The arguments of `reminder.create` besides its ids, as filing sends them. */
export interface IntendedReminder {
  rule: ReminderRule;
  offset_min: number | null;
  anchor: Prayer | null;
  fire_at: string | null;
}

export type ReminderDecision =
  | { kind: 'none' }
  /** F2.9 asks «أفكرك إمتى؟»; no reminder until it is answered. */
  | { kind: 'ask'; reason: 'no_due' | 'no_time' }
  | { kind: 'reminder'; reminder: IntendedReminder };

/** The first moment of a resolved value, or null for a recurrence or a fuzzy time. */
function firstMoment(value: ResolvedValue, clock: ReminderClock): Date | null {
  switch (value.kind) {
    case 'instant':
      return new Date(value.at);
    case 'range':
      return new Date(value.start);
    case 'date': {
      const day = parseIsoDate(value.date);
      return day ? wallTimeOn(day, clock.brief_time, clock.zone) : null;
    }
    case 'recurrence':
    case 'fuzzy':
      return null;
  }
}

const hasDue = ({ due_at, due_date }: ReminderItem) => due_at !== null || due_date !== null;

/** The reminder that filing makes for an extracted item, or why it makes none (see the contract above). */
export function reminderFromIntent(
  intent: ReminderIntent,
  item: ReminderItem,
  clock: ReminderClock,
  buffers?: Partial<PrayerBuffers>,
): ReminderDecision {
  const { remind_at, remind_before_due_min } = intent;
  if (remind_at) {
    const { point, resolution } = remind_at;
    const anchor =
      point.time === null && point.part_of_day !== null
        ? anchorForPart(point.part_of_day, buffers)
        : null;
    const moments = [
      resolution.value,
      ...(resolution.ambiguity?.options.map(({ value }) => value) ?? []),
    ]
      .map((value) => firstMoment(value, clock))
      .filter((moment): moment is Date => moment !== null)
      .sort((a, b) => a.getTime() - b.getTime());
    const [earliest] = moments;
    if (!earliest) return { kind: 'ask', reason: 'no_time' };
    if (anchor) {
      // The resolver gave the anchor's instant or its day; the reminder keeps the day (`anchorDayOf`).
      const { anchor: prayer, offset_min } = anchorToColumns(anchor);
      const date = resolution.value.kind === 'date' ? parseIsoDate(resolution.value.date) : null;
      const day = date ?? anchorDayOf(earliest, offset_min, clock.zone);
      const fire = anchorToInstant(day, anchor, clock.prayerTimes);
      return {
        kind: 'reminder',
        reminder: {
          rule: 'prayer_anchor',
          offset_min,
          anchor: prayer,
          fire_at: fire.toISOString(),
        },
      };
    }
    return {
      kind: 'reminder',
      reminder: {
        rule: 'absolute',
        offset_min: null,
        anchor: null,
        fire_at: earliest.toISOString(),
      },
    };
  }
  if (remind_before_due_min === null) return { kind: 'none' };
  if (!hasDue(item)) return { kind: 'ask', reason: 'no_due' };
  const lead = Math.min(Math.abs(Math.trunc(remind_before_due_min)), MAX_REMINDER_LEAD_MIN);
  // A day-precision deadline has no time to be before: bare «فكرني» reminds at `brief_time` that day.
  const offset_min = lead === 0 && item.due_precision !== 'exact' ? null : lead;
  return {
    kind: 'reminder',
    reminder: { rule: 'relative_to_due', offset_min, anchor: null, fire_at: null },
  };
}
