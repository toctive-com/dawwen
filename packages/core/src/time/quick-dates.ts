// SPDX-License-Identifier: AGPL-3.0-only
// The quick chips of the date editor (F2.4 Behavior 6, T2.4-11): «بكرة», «بعد الضهر», «آخر الأسبوع», «الأسبوع الجاي»,
// «بعد العيد». Each chip is a fixed `WhenSpec` resolved by `resolveEgyptianExpression`, so a chip gives the same day as
// the same phrase said in a capture: prayer times, the week start, the day boundary and the Eid all come from `ctx`.
import type { ResolveContext } from './context.js';
import { type Resolution, type ResolvedValue, resolveEgyptianExpression } from './resolve.js';
import { type WhenSpec, whenSpecSchema } from './when-spec.js';
import { isoDate, parseIsoDate, toLocal } from './zone.js';

export const QUICK_DATE_KEYS = [
  'tomorrow',
  'after_dhuhr',
  'week_end',
  'next_week',
  'after_eid',
] as const;
export type QuickDateKey = (typeof QUICK_DATE_KEYS)[number];

const BLANK: WhenSpec = {
  v: 1,
  role: 'due',
  relation: 'on',
  raw: '',
  anchor: 'none',
  weekday: null,
  qualifier: null,
  week_part: null,
  month_part: null,
  date: null,
  hijri_event: null,
  offset: null,
  part_of_day: null,
  time: null,
  range_end: null,
  recurrence: null,
  fuzzy: null,
  ambiguity_hint: 'none',
};

/** The phrase each chip stands for. `raw` is only a lexical fact here: no text is checked against it. */
const SPECS: Readonly<Record<QuickDateKey, WhenSpec>> = {
  tomorrow: { ...BLANK, raw: 'بكرة', anchor: 'tomorrow' },
  // R02: Dhuhr + 30 min, today if it has not passed, else tomorrow.
  after_dhuhr: { ...BLANK, raw: 'بعد الضهر', part_of_day: 'after_dhuhr' },
  // R09: the last workday of this week (Friday by default, D-097).
  week_end: { ...BLANK, raw: 'آخر الأسبوع', anchor: 'week', qualifier: 'this', week_part: 'end' },
  // R08: the end of next week (Friday by default, D-098).
  next_week: { ...BLANK, raw: 'الأسبوع الجاي', anchor: 'week', qualifier: 'next' },
  // R16: the day after the next Eid ends.
  after_eid: {
    ...BLANK,
    raw: 'بعد العيد',
    relation: 'after',
    anchor: 'hijri_event',
    hijri_event: 'eid',
  },
};

/** A copy of the `WhenSpec` behind a chip, for a caller that stores it with the item (`extraction_items.proposed.when`). */
export const quickDateSpec = (key: QuickDateKey): WhenSpec => whenSpecSchema.parse(SPECS[key]);

/** A day and, when the value names one, a time on the clock of the user's zone: what the picker shows. */
export interface PickedWhen {
  /** `YYYY-MM-DD` in the user's zone. */
  day: string;
  /** `HH:MM`, 24 hours; null for a date without a time. */
  time: string | null;
}

export interface QuickDate {
  key: QuickDateKey;
  resolution: Resolution;
  /** Where the picker moves when the chip is pressed. */
  picked: PickedWhen;
}

const pad = (value: number) => String(value).padStart(2, '0');

/**
 * What the picker shows for a resolved value: an instant becomes its day and time in `zone`, a date stays a day, a range
 * shows its first day. A recurrence or a fuzzy value has no single day: null.
 */
export function pickedWhenOf(value: ResolvedValue, zone: string): PickedWhen | null {
  switch (value.kind) {
    case 'instant': {
      const wall = toLocal(new Date(value.at), zone);
      return { day: isoDate(wall), time: `${pad(wall.hour)}:${pad(wall.minute)}` };
    }
    case 'date':
      return { day: value.date, time: null };
    case 'range': {
      // A range of days has `YYYY-MM-DD` ends; a range of instants has ISO instants.
      if (parseIsoDate(value.start)) return { day: value.start, time: null };
      const wall = toLocal(new Date(value.start), zone);
      return { day: isoDate(wall), time: `${pad(wall.hour)}:${pad(wall.minute)}` };
    }
    case 'recurrence':
    case 'fuzzy':
      return null;
  }
}

/**
 * The quick chips that resolve at `ctx.now`, in the order of `keys`. A chip whose phrase cannot be resolved here, such
 * as «بعد العيد» beyond the reach of the Hijri table, is left out rather than shown with a wrong day. An ambiguous one
 * («العيد» when both Eids are near) takes the resolver's default reading: the user sees the day before choosing it.
 */
export function quickDates(
  ctx: ResolveContext,
  keys: readonly QuickDateKey[] = QUICK_DATE_KEYS,
): QuickDate[] {
  return keys.flatMap((key) => {
    const result = resolveEgyptianExpression(SPECS[key], ctx);
    if (!result.ok) return [];
    const picked = pickedWhenOf(result.resolution.value, ctx.zone);
    return picked ? [{ key, resolution: result.resolution, picked }] : [];
  });
}
