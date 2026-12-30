// SPDX-License-Identifier: AGPL-3.0-only
// Writes `packages/core/src/calendar/hijri-table.ts` (SPIKE-09, T2.4-05): the first day of every Umm al-Qura month,
// read from Node's ICU (`islamic-umalqura`), and for Ramadan, Shawwal and Dhu al-Hijja how long the young moon stays
// up after sunset in Cairo on the evening before. Egypt waits for a sighting, so a month whose moon sets less than
// half an hour after the sun often starts there one day later; `core/calendar` marks those for the confirmation
// (T7.2-05). The phone, the browser and the server then read the same table, whatever their own `Intl` has.
// Run `pnpm hijri:table` to write it, `pnpm hijri:table --check` to compare.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const FIRST_YEAR = 1440;
export const LAST_YEAR = 1480;
const TARGET = join(
  import.meta.dirname,
  '..',
  '..',
  'packages',
  'core',
  'src',
  'calendar',
  'hijri-table.ts',
);

const DAY = 86_400_000;
const RAD = Math.PI / 180;
const sin = (deg: number) => Math.sin(deg * RAD);
const cos = (deg: number) => Math.cos(deg * RAD);

/** Cairo city centre (02 §2.2 default location), at sea level as in SPIKE-09. */
export const CAIRO = { lat: 30.0444, lng: 31.2357 };

interface Equatorial {
  /** Degrees. */
  ra: number;
  dec: number;
  /** The altitude, in degrees, at which the body's upper limb touches the horizon. */
  horizon: number;
}

const daysFromJ2000 = (at: Date) => (at.getTime() - Date.UTC(2000, 0, 1, 12)) / DAY;

function toEquatorial(lambda: number, beta: number, n: number) {
  const epsilon = 23.439 - 0.0000004 * n;
  const ra = Math.atan2(
    sin(lambda) * cos(epsilon) - Math.tan(beta * RAD) * sin(epsilon),
    cos(lambda),
  );
  const dec = Math.asin(sin(beta) * cos(epsilon) + cos(beta) * sin(epsilon) * sin(lambda));
  return { ra: ra / RAD, dec: dec / RAD };
}

/** The Sun by the low-precision formulas of the Astronomical Almanac (about 0.01°). */
export function sun(at: Date): Equatorial {
  const n = daysFromJ2000(at);
  const mean = 280.46 + 0.9856474 * n;
  const anomaly = 357.528 + 0.9856003 * n;
  const lambda = mean + 1.915 * sin(anomaly) + 0.02 * sin(2 * anomaly);
  return { ...toEquatorial(lambda, 0, n), horizon: -0.8333 };
}

/** The Moon by the low-precision series of the Astronomical Almanac (about 0.3°), with its parallax at the horizon. */
export function moon(at: Date): Equatorial {
  const n = daysFromJ2000(at);
  const t = n / 36_525;
  const lambda =
    218.32 +
    481_267.881 * t +
    6.29 * sin(135 + 477_198.87 * t) -
    1.27 * sin(259.3 - 413_335.36 * t) +
    0.66 * sin(235.7 + 890_534.22 * t) +
    0.21 * sin(269.9 + 954_397.74 * t) -
    0.19 * sin(357.5 + 35_999.05 * t) -
    0.11 * sin(186.5 + 966_404.03 * t);
  const beta =
    5.13 * sin(93.3 + 483_202.02 * t) +
    0.28 * sin(228.2 + 960_400.89 * t) -
    0.28 * sin(318.3 + 6_003.15 * t) -
    0.17 * sin(217.6 - 407_332.21 * t);
  const parallax =
    0.9508 +
    0.0518 * cos(135 + 477_198.87 * t) +
    0.0095 * cos(259.3 - 413_335.36 * t) +
    0.0078 * cos(235.7 + 890_534.22 * t) +
    0.0028 * cos(269.9 + 954_397.74 * t);
  // Meeus, ch. 15: the geocentric altitude of the Moon's centre when it rises or sets.
  return { ...toEquatorial(lambda, beta, n), horizon: 0.7275 * parallax - 0.5667 };
}

function altitude(body: Equatorial, at: Date, place = CAIRO): number {
  const sidereal = 280.460_618_37 + 360.985_647_366_29 * daysFromJ2000(at) + place.lng;
  const hourAngle = sidereal - body.ra;
  return (
    Math.asin(sin(place.lat) * sin(body.dec) + cos(place.lat) * cos(body.dec) * cos(hourAngle)) /
    RAD
  );
}

/** The minute at which `body` sets in Cairo in the evening of `date` (`YYYY-MM-DD`), searched from 10:00 UTC. */
export function setting(position: (at: Date) => Equatorial, date: string): Date {
  const start = Date.parse(`${date}T10:00:00Z`);
  let up = true;
  for (let minute = 0; minute <= 14 * 60; minute += 1) {
    const at = new Date(start + minute * 60_000);
    const body = position(at);
    const above = altitude(body, at) > body.horizon;
    if (up && !above) return at;
    up = above;
  }
  throw new Error(`No setting found on ${date}`);
}

/** Minutes from sunset to moonset in Cairo on the evening of `date`; negative when the moon sets first. */
export function moonLagMinutes(date: string): number {
  return Math.round((setting(moon, date).getTime() - setting(sun, date).getTime()) / 60_000);
}

const umalqura = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', {
  timeZone: 'UTC',
  day: 'numeric',
  month: 'numeric',
  year: 'numeric',
});

/** The Umm al-Qura date of a Gregorian day, by the engine's ICU. */
export function engineHijri(time: number): { year: number; month: number; day: number } {
  const parts: Record<string, number> = {};
  // Noon, so that no zone or leap second moves the day.
  for (const { type, value } of umalqura.formatToParts(new Date(time + DAY / 2))) {
    if (type !== 'literal') parts[type] = Number.parseInt(value, 10);
  }
  return { year: parts.year ?? 0, month: parts.month ?? 0, day: parts.day ?? 0 };
}

const iso = (time: number) => new Date(time).toISOString().slice(0, 10);

interface YearRow {
  year: number;
  /** The first day of Muharram. */
  start: string;
  /** Twelve digits, 1 for a month of 30 days and 0 for one of 29. */
  lengths: string;
  /** Moon minutes after sunset in Cairo on the eve of Ramadan, Shawwal and Dhu al-Hijja. */
  moon: [number, number, number];
}

export function hijriYears(first = FIRST_YEAR, last = LAST_YEAR): YearRow[] {
  // Muharram 1440 began in September 2018: start the walk a little before.
  let time = Date.UTC(2018, 7, 1);
  while (engineHijri(time).year < first || engineHijri(time).day !== 1) time += DAY;
  const rows: YearRow[] = [];
  for (let year = first; year <= last; year += 1) {
    const start = time;
    let lengths = '';
    const eves: number[] = [];
    for (let month = 1; month <= 12; month += 1) {
      if (month === 9 || month === 10 || month === 12) eves.push(time - DAY);
      const length = engineHijri(time + 29 * DAY).day === 30 ? 30 : 29;
      lengths += length === 30 ? '1' : '0';
      time += length * DAY;
    }
    const [ramadan = 0, shawwal = 0, dhulHijja = 0] = eves.map((eve) => moonLagMinutes(iso(eve)));
    rows.push({ year, start: iso(start), lengths, moon: [ramadan, shawwal, dhulHijja] });
  }
  return rows;
}

export function renderTable(rows: YearRow[]): string {
  const lines = rows.map(
    ({ year, start, lengths, moon: [r, s, d] }) =>
      `  [${year}, '${start}', '${lengths}', ${r}, ${s}, ${d}],`,
  );
  return [
    '// SPDX-License-Identifier: AGPL-3.0-only',
    '// Generated by `pnpm hijri:table` (tools/scripts/hijri-table.ts) from Node ICU `islamic-umalqura`. Do not edit.',
    '// Per Hijri year: the first day of Muharram, the month lengths (1 = 30 days, 0 = 29) and the minutes the moon',
    '// stays up after sunset in Cairo on the eve of Ramadan, Shawwal and Dhu al-Hijja (negative: it sets first).',
    'export const HIJRI_YEARS: readonly (readonly [number, string, string, number, number, number])[] = [',
    ...lines,
    '];',
    '',
  ].join('\n');
}

/* v8 ignore start -- the command line: `pnpm hijri:table` runs it */
if (process.argv[1] === import.meta.filename) {
  const table = renderTable(hijriYears());
  if (process.argv.includes('--check')) {
    if (readFileSync(TARGET, 'utf8') !== table) {
      console.error('hijri-table.ts is stale: run pnpm hijri:table');
      process.exit(1);
    }
  } else {
    writeFileSync(TARGET, table);
  }
}
/* v8 ignore stop */
