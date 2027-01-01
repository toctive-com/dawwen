// SPDX-License-Identifier: AGPL-3.0-only
// The answer of `close.day` (03-ai §1.2, F5.3 Behavior 2.3 and "AI", prompt v1): the owner's free-form close-the-day
// answer as moves on plan-entry handles `L<n>` (and, for an open item the plan does not hold, `I<n>`), never ids
// (§5.3 rule 1). A time phrase is a `WhenSpecWire` of lexical facts that code resolves through F2.4, so the model never
// writes a date. F5.3 writes `when: WhenSpec|null` and `person_mention: string|null`; here an absent `when` is the empty
// wire (`raw: ""`, every field empty) and an absent mention `""`, so the schema adds no union (§5.4.4) and every
// provider's strict mode accepts it. `when` is one object, not a list of at most one as in `search.rewrite`: inside the
// `moves` list a list would nest `rec_byday` deeper than the strict-schema limit of 5 levels.
import { type WhenSpecWire, whenSpecWireSchema } from '@dawwen/core';
import { z } from 'zod';

/** A plan entry of the day's plan (F5.1 Behavior 6: `plans.summary.handle_map`). */
export const PLAN_ENTRY_HANDLE = /^L\d{1,3}$/;
/** An open item of the day that is not in the plan (F5.3 edge case «وكمان الفاتورة خلصت»). */
export const ITEM_HANDLE = /^I\d{1,3}$/;

/**
 * The quick actions of the settle step (F5.3 Behavior 2.2): خلصت · بكرة / يوم تاني · مش هعملها · (someday) · أديها لحد.
 * `move` without a `when` is «بكرة», the next workday.
 */
export const CLOSE_DAY_ACTIONS = ['done', 'move', 'drop', 'someday', 'delegate'] as const;
export type CloseDayAction = (typeof CLOSE_DAY_ACTIONS)[number];

/**
 * Whether the model could place every part of the answer: `part` when something it heard matched no handle or no
 * action, `none` when it understood nothing. Code also decides this on its own (unknown handles, dates it cannot
 * resolve); either one sends the owner to the tap list with «مفهمتش كله — كمّل بإيدك».
 */
export const CLOSE_DAY_UNDERSTOOD = ['all', 'part', 'none'] as const;
export type CloseDayUnderstood = (typeof CLOSE_DAY_UNDERSTOOD)[number];

/** A plan holds at most 40 entries (F5.1); room for the model to list a bulk «الباقي كله بكرة» in full. */
export const CLOSE_DAY_MAX_MOVES = 60;
export const CLOSE_DAY_MAX_EXTRA_MOVES = 10;
export const CLOSE_DAY_MAX_INSIGHTS = 2;
export const CLOSE_DAY_MAX_SUMMARY_CHARS = 200;
export const CLOSE_DAY_MAX_INSIGHT_CHARS = 120;
export const CLOSE_DAY_MAX_PERSON_CHARS = 60;

/** The empty `when`: no day was said. */
export const NO_WHEN: WhenSpecWire = {
  v: 1,
  raw: '',
  role: 'start',
  relation: 'on',
  anchor: 'none',
  weekday: 'none',
  qualifier: 'none',
  week_part: 'none',
  month_part: 'none',
  date: '',
  hijri_event: 'none',
  offset: 0,
  offset_unit: 'none',
  part_of_day: 'none',
  time: '',
  time_clock: 'none',
  fuzzy: 'none',
  ambiguity_hint: 'none',
  end_raw: '',
  end_anchor: 'absent',
  end_weekday: 'none',
  end_qualifier: 'none',
  end_week_part: 'none',
  end_month_part: 'none',
  end_date: '',
  end_hijri_event: 'none',
  end_part_of_day: 'none',
  end_time: '',
  end_time_clock: 'none',
  rec_freq: 'none',
  rec_interval: 0,
  rec_byday: [],
  rec_bymonthday: 0,
  rec_month_part: 'none',
};

const moveFields = {
  action: z.enum(CLOSE_DAY_ACTIONS),
  /**
   * `move` only: the day as said («الحد», «يوم الخميس الجاي»). The empty wire (`raw: ""`) for a plain «بكرة» and for
   * every other action: code then uses the next workday.
   */
  when: whenSpecWireSchema,
  /** `delegate` only: the person as the owner said it («حسن», «أستاذ مجدي»); `""` otherwise. */
  person_mention: z.string().max(CLOSE_DAY_MAX_PERSON_CHARS),
};

export const closeDayMoveSchema = z.object({
  entry: z.string().regex(PLAN_ENTRY_HANDLE),
  ...moveFields,
});
export type CloseDayMove = z.infer<typeof closeDayMoveSchema>;

export const closeDayExtraMoveSchema = z.object({
  item: z.string().regex(ITEM_HANDLE),
  ...moveFields,
});
export type CloseDayExtraMove = z.infer<typeof closeDayExtraMoveSchema>;

export const closeDayResultSchema = z.object({
  /** One line in Egyptian Arabic of what the owner said, for the diff preview. */
  summary: z.string().max(CLOSE_DAY_MAX_SUMMARY_CHARS),
  moves: z.array(closeDayMoveSchema).max(CLOSE_DAY_MAX_MOVES),
  /** Open items outside the plan that the answer settles; each one needs the owner's confirmation. */
  extra_moves: z.array(closeDayExtraMoveSchema).max(CLOSE_DAY_MAX_EXTRA_MOVES),
  /** At most one or two neutral observations («أغلب المتأجل النهارده كان مكالمات»); `[]` when none is meaningful. */
  insights: z.array(z.string().min(1).max(CLOSE_DAY_MAX_INSIGHT_CHARS)).max(CLOSE_DAY_MAX_INSIGHTS),
  understood: z.enum(CLOSE_DAY_UNDERSTOOD),
});

export type CloseDayResult = z.infer<typeof closeDayResultSchema>;
