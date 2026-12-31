// SPDX-License-Identifier: AGPL-3.0-only
// Parts of the day (T2.4-03): R02 «الصبح بدري · الصبح · الضهر · بعد الضهر · العصر · … · نص الليل» anchored on the prayer
// times of `core/time/prayer.ts` (`adhan`, Egyptian method; 02 §7.3) and R17, the Ramadan phrases «بعد الفطار · قبل
// الفطار · بعد التراويح · السحور». The prayer times come through `ctx.prayer_times`, so the place (the user's city,
// D-042) and the method are the caller's; whether a day is in Ramadan comes from `ctx.calendar` (`core/calendar` over
// `calendar_overrides`, 02 §2.7), never from `seasons` and never from the device.
import type { ResolveContext } from './context.js';
import type { RuleId } from './resolution.js';
import type { PartOfDay, WhenSpec } from './when-spec.js';
import {
  addDays,
  compareDates,
  fromLocal,
  type LocalDate,
  weekdayOf,
  type ZonedInstant,
} from './zone.js';
import { DEFAULT_SUHOOR_OFFSET_MIN } from './prayer.js';

/** The parts of the day this file resolves: every one but «آخر النهار» (R05, `relative.ts`). */
export type PrayerAnchoredPart = Exclude<PartOfDay, 'work_end'>;

type Prayer = 'fajr' | 'sunrise' | 'dhuhr' | 'asr' | 'maghrib' | 'isha';

/** R02 «بعد الضهر» = Dhuhr + 30 min; the same for every «بعد <صلاة>». */
export const AFTER_PRAYER_MIN = 30;
/** «قبل المغرب» as a reminder or a start: 30 min before the adhan. As a deadline it is the adhan itself. */
export const BEFORE_PRAYER_MIN = 30;
/** F2.4 edge case: «بعد صلاة الجمعة» = Friday Dhuhr + 45 min (the sermon comes first). */
export const AFTER_JUMUAH_MIN = 45;
/** R17 «بعد الفطار» = Maghrib + 45 min. */
export const AFTER_IFTAR_MIN = 45;
/** R17 «قبل الفطار» = Maghrib − 60 min. */
export const BEFORE_IFTAR_MIN = 60;
/** R17 «بعد التراويح» = Isha + 90 min; «التراويح» itself starts at Isha. */
export const AFTER_TARAWEEH_MIN = 90;
/** R17: a Ramadan phrase said of a day outside Ramadan still resolves, with this confidence. */
export const OUTSIDE_RAMADAN_CONFIDENCE = 0.6;

const MINUTE = 60_000;
const FRIDAY = 5;

/** A time of the day: a prayer of that day plus minutes, or a wall-clock minute (1440 is the next midnight). */
type Mark = { prayer: Prayer; plus: number } | { clock: number };

interface PartRule {
  rule: RuleId;
  at: Mark;
  /** The span the phrase covers, for the explanation (R02: «window stored in explanation»). */
  window: [Mark, Mark] | null;
  /** Said as a deadline, the part ends at this mark instead («لازم أخلص قبل المغرب» = by the Maghrib adhan). */
  due?: Mark;
  /** Only on a Friday: «صلاة الجمعة». */
  friday?: true;
  /** R17: the fasting day this part belongs to, in days from its own date (taraweeh is the night before it). */
  fastDay?: number;
}

const prayer = (name: Prayer, plus = 0): Mark => ({ prayer: name, plus });
const clock = (hour: number, minute = 0): Mark => ({ clock: hour * 60 + minute });

const after = (name: Prayer, until: Mark): PartRule => ({
  rule: 'R02',
  at: prayer(name, AFTER_PRAYER_MIN),
  window: [prayer(name), until],
});
const before = (name: Prayer): PartRule => ({
  rule: 'R02',
  at: prayer(name, -BEFORE_PRAYER_MIN),
  window: [prayer(name, -BEFORE_PRAYER_MIN), prayer(name)],
  due: prayer(name),
});
const anchor = (name: Prayer): PartRule => ({ rule: 'R02', at: prayer(name), window: null });
const fixed = (mark: Mark): PartRule => ({ rule: 'R02', at: mark, window: null });

/**
 * The F2.4 R02 and R17 rows, one entry per `part_of_day`. The lexicon (T2.4-07) reads «الضهر» as both `dhuhr` and
 * `noon`, «بعد الضهر» as `after_dhuhr` and `afternoon`, «المغرب»/«المسا» as `maghrib` and `evening`: those pairs agree.
 */
export const PART_RULES: Readonly<Record<PrayerAnchoredPart, PartRule>> = {
  // «الصبح بدري»: Fajr, the window running to 07:30.
  early_morning: { rule: 'R02', at: prayer('fajr'), window: [prayer('fajr'), clock(7, 30)] },
  morning: fixed(clock(9)),
  noon: anchor('dhuhr'),
  afternoon: after('dhuhr', prayer('asr')),
  evening: anchor('maghrib'),
  night: fixed(clock(21)),
  late_night: fixed(clock(23, 30)),
  // «نص الليل»: 00:00 of the next date, so «بكرة نص الليل» is the night after tomorrow's evening.
  midnight: fixed(clock(24)),
  fajr: anchor('fajr'),
  dhuhr: anchor('dhuhr'),
  asr: anchor('asr'),
  maghrib: anchor('maghrib'),
  isha: anchor('isha'),
  before_fajr: before('fajr'),
  before_dhuhr: before('dhuhr'),
  before_asr: before('asr'),
  before_maghrib: before('maghrib'),
  before_isha: before('isha'),
  after_fajr: after('fajr', prayer('sunrise')),
  after_dhuhr: after('dhuhr', prayer('asr')),
  after_asr: after('asr', prayer('maghrib')),
  after_maghrib: after('maghrib', prayer('isha')),
  after_isha: after('isha', clock(24)),
  jumuah: { rule: 'R02', at: prayer('dhuhr'), window: null, friday: true },
  after_jumuah: {
    rule: 'R02',
    at: prayer('dhuhr', AFTER_JUMUAH_MIN),
    window: [prayer('dhuhr'), prayer('asr')],
    friday: true,
  },
  // R17. The suhoor of a day is before that day's Fajr (`ramadan_profile.suhoor_offset_min`, E7 F7.2).
  suhoor: {
    rule: 'R17',
    at: prayer('fajr', -DEFAULT_SUHOOR_OFFSET_MIN),
    window: [prayer('fajr', -DEFAULT_SUHOOR_OFFSET_MIN), prayer('fajr')],
  },
  before_iftar: {
    rule: 'R17',
    at: prayer('maghrib', -BEFORE_IFTAR_MIN),
    window: [prayer('maghrib', -BEFORE_IFTAR_MIN), prayer('maghrib')],
  },
  iftar: { rule: 'R17', at: prayer('maghrib'), window: null },
  after_iftar: {
    rule: 'R17',
    at: prayer('maghrib', AFTER_IFTAR_MIN),
    window: [prayer('maghrib'), prayer('isha')],
  },
  // Taraweeh is prayed on the night before a fasting day: the first on the eve of Ramadan, none on the eve of Eid. So
  // «أول تراويح» is colloquially the eve of the first day; the explanation (T2.7) should say «ليلة أول يوم رمضان».
  taraweeh: {
    rule: 'R17',
    at: prayer('isha'),
    window: [prayer('isha'), prayer('isha', AFTER_TARAWEEH_MIN)],
    fastDay: 1,
  },
  after_taraweeh: {
    rule: 'R17',
    at: prayer('isha', AFTER_TARAWEEH_MIN),
    window: null,
    fastDay: 1,
  },
};

export const isPrayerAnchoredPart = (part: PartOfDay | null): part is PrayerAnchoredPart =>
  part !== null && part !== 'work_end';

/**
 * «Is Ramadan mode active on date D?» (02 §7.3), asked of `core/calendar`: a `ramadan` row covering the day, the
 * owner-shifted one winning inside the provider (T2.4-05/T7.2-01).
 */
export function isRamadanDay(date: LocalDate, ctx: ResolveContext): boolean {
  return ctx.calendar
    .days(date, date)
    .some(
      (row) =>
        row.kind === 'ramadan' &&
        compareDates(row.start, date) <= 0 &&
        compareDates(date, row.end) <= 0,
    );
}

function instantOf(mark: Mark, date: LocalDate, ctx: ResolveContext): ZonedInstant {
  if ('clock' in mark) {
    const days = Math.floor(mark.clock / 1440);
    const minute = mark.clock % 1440;
    return fromLocal(
      { ...addDays(date, days), hour: Math.floor(minute / 60), minute: minute % 60 },
      ctx.zone,
    );
  }
  // Prayer times are instants already, and the minutes after them elapsed time: no clock change can shift them.
  const base = ctx.prayer_times(date)[mark.prayer];
  return { instant: new Date(base.getTime() + mark.plus * MINUTE), shift: 'exact' };
}

export interface PartOfDayInstant {
  at: ZonedInstant;
  /** When the part is over, so that a later one is meant: the adhan of «قبل <صلاة>», else `at`. */
  over: Date;
  /** When the part has begun, for a time log: the start of its window, else `at`. */
  begun: Date;
  /** The day it was computed on: `date`, or the Friday on or after it for «صلاة الجمعة». */
  date: LocalDate;
  rule: RuleId;
  confidence: number;
  window: { start: Date; end: Date } | null;
}

/** The instant `part` names on `date` (the day it is said of) for a spec of `role`. */
export function partOfDayOn(
  part: PrayerAnchoredPart,
  date: LocalDate,
  ctx: ResolveContext,
  role: WhenSpec['role'],
): PartOfDayInstant {
  const rule = PART_RULES[part];
  // «بعد صلاة الجمعة» said of a Thursday is the next Friday's (F2.4 edge cases).
  const day = rule.friday ? addDays(date, (FRIDAY - weekdayOf(date) + 7) % 7) : date;
  const mark = role === 'due' && rule.due ? rule.due : rule.at;
  const confidence =
    rule.rule === 'R17' && !isRamadanDay(addDays(day, rule.fastDay ?? 0), ctx)
      ? OUTSIDE_RAMADAN_CONFIDENCE
      : 1;
  const window = rule.window && {
    start: instantOf(rule.window[0], day, ctx).instant,
    end: instantOf(rule.window[1], day, ctx).instant,
  };
  const at = instantOf(mark, day, ctx);
  return {
    at,
    over: rule.due ? instantOf(rule.due, day, ctx).instant : at.instant,
    begun: window?.start ?? at.instant,
    date: day,
    rule: rule.rule,
    confidence,
    window,
  };
}
