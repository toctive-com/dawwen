// SPDX-License-Identifier: AGPL-3.0-only
// F2.4 R19, an absolute date: «15/3», «١٥ مارس», «15 March», «خمستاشر تلاتة», and the Hijri «١٠ رمضان». The model
// records the day and month it heard (`anchor: 'date'`, D/M order is the Egyptian convention and the model's job);
// this file picks the year. `relative.ts` then applies the relation and the time of day as for any other day.
import type { HijriDate, ResolveContext } from './context.js';
import type { WhenPoint } from './when-spec.js';
import { addDays, addMonths, compareDates, daysInMonth, type LocalDate } from './zone.js';

/** The days an absolute date names: one day, or a whole month when only the month was said («في مارس»). */
export interface DateSpan {
  first: LocalDate;
  last: LocalDate;
  precision: 'day' | 'month';
}

/** How far a date without a year may be pushed to find a year that has it (29/2 → the next leap year). */
const YEARS_TO_TRY = 8;

/** A year written with two digits («15/3/27») is this century's. */
const fullYear = (year: number) => (year < 100 ? 2000 + year : year);

/**
 * Which way a date without a year leans: a deadline or a plan is the next such date, a time log the last one, since
 * what is logged has happened. (R19's exception for a note about the past needs the item type, which the extract stage
 * knows and the resolver does not; until it passes it, such a note leans forward like any other item.)
 */
type Lean = 'forward' | 'back';

function gregorian(
  date: NonNullable<WhenPoint['date']>,
  today: LocalDate,
  lean: Lean,
): DateSpan | null {
  const { day, month } = date;
  const year = date.year === null ? null : fullYear(date.year);
  if (month === null) {
    if (day === null) return null;
    // «يوم 15»: this month's, else the next month that has the day.
    const step = lean === 'forward' ? 1 : -1;
    for (let shift = 0; Math.abs(shift) <= 12; shift += step) {
      const first = addMonths({ ...today, day: 1 }, shift);
      if (day > daysInMonth(first.year, first.month)) continue;
      const candidate = { ...first, day };
      const passed = compareDates(candidate, today);
      if (shift !== 0 || (lean === 'forward' ? passed >= 0 : passed <= 0)) {
        return { first: candidate, last: candidate, precision: 'day' };
      }
    }
    return null;
  }
  const spanIn = (y: number): DateSpan | null => {
    if (day === null) {
      return {
        first: { year: y, month, day: 1 },
        last: { year: y, month, day: daysInMonth(y, month) },
        precision: 'month',
      };
    }
    if (day > daysInMonth(y, month)) return null;
    const one = { year: y, month, day };
    return { first: one, last: one, precision: 'day' };
  };
  if (year !== null) return spanIn(year);
  // The date this year unless it has passed (a log: unless it is still to come), else the next year that has it.
  for (let shift = 0; shift <= YEARS_TO_TRY; shift += 1) {
    const span = spanIn(today.year + (lean === 'forward' ? shift : -shift));
    if (!span) continue;
    const fits =
      lean === 'forward'
        ? compareDates(span.last, today) >= 0
        : compareDates(span.first, today) <= 0;
    if (shift > 0 || fits) return span;
  }
  return null;
}

/** The Gregorian days of Hijri month `month` of `year`, from the calendar of the context (SPIKE-09). */
function hijriMonth(year: number, month: number, ctx: ResolveContext): DateSpan | null {
  const first = ctx.hijri.fromHijri({ year, month, day: 1 });
  const next = month === 12 ? { year: year + 1, month: 1 } : { year, month: month + 1 };
  const after = ctx.hijri.fromHijri({ ...next, day: 1 });
  if (!first || !after) return null;
  return { first, last: addDays(after, -1), precision: 'month' };
}

function hijri(
  date: NonNullable<WhenPoint['date']>,
  today: LocalDate,
  lean: Lean,
  ctx: ResolveContext,
): DateSpan | null {
  const now: HijriDate = ctx.hijri.toHijri(today);
  const { day } = date;
  const step = lean === 'forward' ? 1 : -1;
  const inMonth = (span: DateSpan | null): DateSpan | null => {
    if (!span || day === null) return span;
    // «٣٠ رمضان» in a month of 29 days, which sighting decides, is its last day, not the 30th of a later year.
    const one = addDays(span.first, day - 1);
    const last = compareDates(one, span.last) > 0 ? span.last : one;
    return { first: last, last, precision: 'day' };
  };
  const fits = (span: DateSpan) =>
    lean === 'forward' ? compareDates(span.last, today) >= 0 : compareDates(span.first, today) <= 0;
  if (date.month === null) {
    if (day === null) return null;
    for (let shift = 0; Math.abs(shift) <= 12; shift += step) {
      const index = now.year * 12 + (now.month - 1) + shift;
      const span = inMonth(hijriMonth(Math.floor(index / 12), (index % 12) + 1, ctx));
      if (span && (shift !== 0 || fits(span))) return span;
    }
    return null;
  }
  if (date.year !== null) return inMonth(hijriMonth(date.year, date.month, ctx));
  for (let shift = 0; Math.abs(shift) <= YEARS_TO_TRY; shift += step) {
    const span = inMonth(hijriMonth(now.year + shift, date.month, ctx));
    if (span && (shift !== 0 || fits(span))) return span;
  }
  return null;
}

/**
 * R19: the days `point.date` names, counted from `today`; null when no calendar day matches (a Hijri date outside the
 * table, a 31st that no month near has). Without a year, a past date is next year's («15/3» said in April).
 */
export function dateSpan(
  point: WhenPoint,
  ctx: ResolveContext,
  today: LocalDate,
  lean: Lean,
): DateSpan | null {
  if (point.date === null) return null;
  return point.date.calendar === 'hijri'
    ? hijri(point.date, today, lean, ctx)
    : gregorian(point.date, today, lean);
}
