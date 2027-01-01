// SPDX-License-Identifier: AGPL-3.0-only
// `core/calendar` (02 §2.7, F2.4 `ctx.calendar`): the days of `calendar_overrides` the resolvers read, with the
// built-in rows (holidays.ts) underneath. Until T7.2-01 creates the table inside M1, callers pass no rows and get the
// computed-only stub plus the curated list; after it, they pass the rows visible to the user (system-tenant curated
// rows, the tenant's computed and user rows, the user's and the workspace's days off).
//
// One holiday, one row: rows that are the same occurrence (same kind, same built-in holiday or name, same Hijri year
// or else the same Gregorian year of `start_date`) collapse to one. The owner's row (`source='user'`: a confirmed or
// shifted Ramadan, a decree move) beats a curated row, which beats a computed one; then the narrower scope
// (workspace, then user, then tenant), then the confirmed row, then the latest `updated_at`. A deleted row is ignored.
// Each row stands alone: shifting Ramadan does not move Eid al-Fitr (Egypt announces each sighting separately), so the
// owner confirms Ramadan, Eid al-Fitr and Eid al-Adha one by one (T7.2-05 offers each after the one before).
import type { CalendarDay, CalendarProvider } from '../time/context.js';
import { normalizeArabic } from '../text/normalize.js';
import { compareDates, type LocalDate, parseIsoDate } from '../time/zone.js';
import { hijriOf } from './hijri.js';
import { builtInDays, HOLIDAY_KEYS, HOLIDAYS, holidayKeyOf } from './holidays.js';

const HIJRI_HOLIDAYS: ReadonlySet<string> = new Set(
  HOLIDAY_KEYS.filter((key) => HOLIDAYS[key].date.calendar === 'hijri'),
);

/** A `calendar_overrides` row (02 §2.7) as the database or the sync stream gives it. */
export interface CalendarOverrideRow {
  id: string;
  user_id: string | null;
  workspace_id: string | null;
  kind: CalendarDay['kind'];
  name: string;
  name_alt: string | null;
  /** `YYYY-MM-DD` */
  start_date: string;
  /** `YYYY-MM-DD`, inclusive. */
  end_date: string;
  hijri_year: number | null;
  source: CalendarDay['source'];
  confirmed_at: string | null;
  updated_at: string;
  deleted_at: string | null;
  /**
   * The built-in holiday the row is (`HolidayKey`): the seeded rows and an owner-confirmed decree move store it. When
   * it is null, or names no holiday that this build knows, the holiday is found from `name`/`name_alt`, so a row named
   * only «إجازة رسمية» stands beside the built-in day.
   */
  holiday_key: string | null;
}

interface Candidate {
  day: CalendarDay;
  identity: string;
  scope: number;
  updated: string;
}

const SOURCE_RANK: Readonly<Record<CalendarDay['source'], number>> = {
  user: 3,
  curated: 2,
  computed: 1,
};

const HIJRI_KINDS: ReadonlySet<CalendarDay['kind']> = new Set(['ramadan', 'eid_fitr', 'eid_adha']);

/**
 * Which occurrence a row is. Ramadan and the Eids are one per Hijri year whatever their name (the `deterministic_id`
 * `(kind, hijri_year)` of computed rows, 02 §2.7; taken from `start_date` when a row has none). A public holiday is
 * its built-in holiday (or, failing that, its folded name) in its Hijri year for an Islamic holiday, else in the
 * Gregorian year of its start.
 */
function identity(day: CalendarDay, hijriYear: number | null): string | null {
  if (day.kind === 'company_day_off' || day.kind === 'personal_day_off') return null;
  const hijri = HIJRI_KINDS.has(day.kind) || HIJRI_HOLIDAYS.has(day.key ?? '');
  const year = hijri ? (hijriYear ?? hijriOf(day.start)?.year ?? null) : null;
  const when = year === null ? `g${day.start.year}` : `h${year}`;
  if (HIJRI_KINDS.has(day.kind)) return `${day.kind}|${when}`;
  return `${day.kind}|${day.key ?? normalizeArabic(day.name)}|${when}`;
}

function fromRow(row: CalendarOverrideRow): Candidate | null {
  const start = parseIsoDate(row.start_date);
  const end = parseIsoDate(row.end_date);
  if (row.deleted_at !== null || !start || !end || compareDates(end, start) < 0) return null;
  const day: CalendarDay = {
    kind: row.kind,
    // Ramadan and the Eids are their kind, whatever the row calls them.
    key: HIJRI_KINDS.has(row.kind)
      ? row.kind
      : holidayKeyOf(row.name, row.name_alt, row.holiday_key),
    name: row.name,
    start,
    end,
    source: row.source,
    // The owner wrote it: no need to confirm what they set.
    confirmed: row.source === 'user' || row.confirmed_at !== null,
  };
  return {
    day,
    identity: identity(day, row.hijri_year) ?? `row|${row.id}`,
    scope: row.workspace_id !== null ? 2 : row.user_id !== null ? 1 : 0,
    updated: row.updated_at,
  };
}

/** True when `a` should replace `b` as the occurrence's row. */
function beats(a: Candidate, b: Candidate): boolean {
  return (
    (SOURCE_RANK[a.day.source] - SOURCE_RANK[b.day.source] ||
      a.scope - b.scope ||
      Number(a.day.confirmed) - Number(b.day.confirmed) ||
      a.updated.localeCompare(b.updated)) > 0
  );
}

const overlaps = (day: CalendarDay, from: LocalDate, to: LocalDate) =>
  compareDates(day.end, from) >= 0 && compareDates(day.start, to) <= 0;

export interface CalendarProviderOptions {
  /** The visible `calendar_overrides` rows; none until T7.2-01. */
  rows?: readonly CalendarOverrideRow[];
  /** False to serve the rows alone, once T7.2-01 stores the built-in ones too. Default true. */
  builtIn?: boolean;
}

/**
 * The `CalendarProvider` of the resolver context. Pure: the same rows give the same days on every client.
 * `days(from, to)` returns every winning row that touches those days, in date order.
 */
export function calendarProvider(options: CalendarProviderOptions = {}): CalendarProvider {
  const rows = (options.rows ?? []).map(fromRow).filter((row) => row !== null);
  const builtIn = new Map<number, Candidate[]>();
  const builtInYear = (year: number) => {
    let days = builtIn.get(year);
    if (!days) {
      days = builtInDays(year).map(({ hijri_year, egypt_may_lag: _, ...day }) => ({
        day,
        identity: identity(day, hijri_year) as string,
        scope: 0,
        updated: '',
      }));
      builtIn.set(year, days);
    }
    return days;
  };
  return {
    days(from, to) {
      const candidates = [...rows];
      if (options.builtIn !== false) {
        // A moved row may sit in another year than its built-in day: take one year on each side.
        for (let year = from.year - 1; year <= to.year + 1; year += 1) {
          candidates.push(...builtInYear(year));
        }
      }
      const winners = new Map<string, Candidate>();
      for (const candidate of candidates) {
        const current = winners.get(candidate.identity);
        if (!current || beats(candidate, current)) winners.set(candidate.identity, candidate);
      }
      return [...winners.values()]
        .map(({ day }) => day)
        .filter((day) => overlaps(day, from, to))
        .sort((a, b) => compareDates(a.start, b.start) || compareDates(a.end, b.end));
    },
  };
}
