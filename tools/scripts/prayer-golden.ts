// SPDX-License-Identifier: AGPL-3.0-only
// Writes `packages/testing/src/prayer/fixtures/timetable.gen.ts` (F5.6, T5.6-08): the golden prayer timetable of Cairo,
// Alexandria and Aswan that `core/time/prayer.ts` is checked against, on every platform.
//
// The times are NOT taken from `core/time/prayer.ts` or from `adhan`: a golden file made by the code under test would
// only prove that the code agrees with itself. They come from a second, independent implementation below: the NOAA
// solar-position equations (Meeus, "Astronomical Algorithms", ch. 25, as in NOAA's solar calculator), solved per event
// by iteration, with the parameters of the Egyptian General Authority of Survey (Fajr at 19.5° and Isha at 17.5° below
// the horizon, sunrise and sunset at 0.833° below, Shafi Asr, Dhuhr at the solar transit with no extra minute;
// SPIKE-09). Two implementations of the same astronomy agree to the minute almost always; the tests allow ±1 min
// (F5.6 AC 1), the tolerance at which the newspaper tables of SPIKE-09 also agree with both.
//
// Next to them the file carries the times printed in Egyptian newspapers that SPIKE-09 quotes (with their URLs): the
// external reference of F5.6 AC 1. The official year tables may not be copied (SPIKE-09), so only those 12 rows are.
//
// Offsets from UTC come from the time-zone data of the Node that runs this script (Africa/Cairo with summer time), and
// are written into the file so that a test can check its own engine's zone data against them.
//
// Run `pnpm prayer:golden` to write the file, `pnpm prayer:golden --check` to compare.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const TARGET = join(
  import.meta.dirname,
  '..',
  '..',
  'packages',
  'testing',
  'src',
  'prayer',
  'fixtures',
  'timetable.gen.ts',
);

const RAD = Math.PI / 180;
const sin = (deg: number) => Math.sin(deg * RAD);
const cos = (deg: number) => Math.cos(deg * RAD);
const tan = (deg: number) => Math.tan(deg * RAD);
const asin = (x: number) => Math.asin(x) / RAD;
const acos = (x: number) => Math.acos(x) / RAD;
const atan2 = (y: number, x: number) => Math.atan2(y, x) / RAD;

/** City centres, the coordinates the app stores for each city (D-042) and that SPIKE-09 used. */
export const CITIES = {
  Cairo: { latitude: 30.0444, longitude: 31.2357 },
  Alexandria: { latitude: 31.2001, longitude: 29.9187 },
  Aswan: { latitude: 24.0889, longitude: 32.8998 },
} as const;
export type City = keyof typeof CITIES;

export const NAMES = ['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha'] as const;
type Name = (typeof NAMES)[number];

/** Why a day is in the table. */
type Tag = 'printed' | 'season' | 'dst-eve' | 'dst-start' | 'dst-end' | 'dst-after' | 'ramadan';

/**
 * The days. Summer time in Egypt starts at midnight on the last Friday of April (that night has no hour 00:00–01:00)
 * and ends at midnight after the last Thursday of October (23:00–24:00 is lived twice). Ramadan 1447 started in Egypt on
 * 19 February 2026; 1448 and 1449 are SPIKE-09's forecasts.
 */
export const DAYS: ReadonlyArray<readonly [string, readonly Tag[]]> = [
  ['2026-01-11', ['printed']],
  ['2026-02-19', ['ramadan']],
  ['2026-03-05', ['ramadan']],
  ['2026-03-19', ['ramadan']],
  ['2026-03-20', ['season']],
  ['2026-04-23', ['dst-eve']],
  ['2026-04-24', ['dst-start', 'printed']],
  ['2026-04-25', ['dst-after']],
  ['2026-06-21', ['season']],
  ['2026-07-29', ['printed']],
  ['2026-09-23', ['season']],
  ['2026-10-23', ['printed']],
  ['2026-10-29', ['dst-end']],
  ['2026-10-30', ['dst-after']],
  ['2026-12-21', ['season']],
  ['2027-02-08', ['ramadan']],
  ['2027-02-22', ['ramadan']],
  ['2027-03-08', ['ramadan']],
  ['2027-04-29', ['dst-eve']],
  ['2027-04-30', ['dst-start']],
  ['2027-05-01', ['dst-after']],
  ['2027-10-28', ['dst-end']],
  ['2027-10-29', ['dst-after']],
  ['2028-01-28', ['ramadan']],
  ['2028-02-11', ['ramadan']],
  ['2028-02-25', ['ramadan']],
];

type Row = readonly [string, string, string, string, string, string];

/** SPIKE-09 (docs/spikes/SPIKE-09.md): times printed in Egyptian newspapers, Cairo wall clock. */
export const PRINTED: Record<string, { source: string; times: Record<City, Row> }> = {
  '2026-01-11': {
    source: 'https://www.elbalad.news/6830754',
    times: {
      Cairo: ['05:20', '06:52', '12:03', '14:55', '17:14', '18:36'],
      Alexandria: ['05:27', '07:00', '12:08', '14:57', '17:17', '18:40'],
      Aswan: ['05:06', '06:33', '11:56', '14:59', '17:20', '18:37'],
    },
  },
  '2026-04-24': {
    source: 'https://gate.ahram.org.eg/News/5588401.aspx',
    times: {
      Cairo: ['04:46', '06:19', '12:53', '16:30', '19:28', '20:51'],
      Alexandria: ['04:48', '06:23', '12:59', '16:37', '19:35', '20:59'],
      Aswan: ['04:53', '06:19', '12:47', '16:15', '19:14', '20:31'],
    },
  },
  '2026-07-29': {
    source: 'https://gate.ahram.org.eg/News/5838681.aspx',
    times: {
      Cairo: ['04:33', '06:12', '13:01', '16:38', '19:51', '21:18'],
      Alexandria: ['04:34', '06:15', '13:07', '16:46', '19:58', '21:27'],
      Aswan: ['04:45', '06:16', '12:55', '16:19', '19:33', '20:54'],
    },
  },
  '2026-10-23': {
    source: 'https://gate.ahram.org.eg/News/5944305.aspx',
    times: {
      Cairo: ['05:35', '07:02', '12:39', '15:51', '18:16', '19:34'],
      Alexandria: ['05:40', '07:09', '12:44', '15:55', '18:20', '19:39'],
      Aswan: ['05:27', '06:49', '12:33', '15:49', '18:16', '19:29'],
    },
  },
};

interface Sun {
  /** Degrees. */
  declination: number;
  /** Minutes: apparent minus mean solar time. */
  equationOfTime: number;
}

/** NOAA's solar position at a Julian day (Meeus ch. 25, apparent longitude, corrected obliquity). */
export function sunAt(julianDay: number): Sun {
  const t = (julianDay - 2451545) / 36525;
  const meanLongitude = (((280.46646 + t * (36000.76983 + t * 0.0003032)) % 360) + 360) % 360;
  const meanAnomaly = 357.52911 + t * (35999.05029 - 0.0001537 * t);
  const eccentricity = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
  const center =
    sin(meanAnomaly) * (1.914602 - t * (0.004817 + 0.000014 * t)) +
    sin(2 * meanAnomaly) * (0.019993 - 0.000101 * t) +
    sin(3 * meanAnomaly) * 0.000289;
  const trueLongitude = meanLongitude + center;
  const omega = 125.04 - 1934.136 * t;
  const apparentLongitude = trueLongitude - 0.00569 - 0.00478 * sin(omega);
  const meanObliquity =
    23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60;
  const obliquity = meanObliquity + 0.00256 * cos(omega);
  const declination = asin(sin(obliquity) * sin(apparentLongitude));
  const y = tan(obliquity / 2) ** 2;
  const equationOfTime =
    4 *
    (y * sin(2 * meanLongitude) -
      2 * eccentricity * sin(meanAnomaly) +
      4 * eccentricity * y * sin(meanAnomaly) * cos(2 * meanLongitude) -
      0.5 * y * y * sin(4 * meanLongitude) -
      1.25 * eccentricity * eccentricity * sin(2 * meanAnomaly)) *
    (1 / RAD);
  return { declination, equationOfTime };
}

/** Julian day of 00:00 UTC on a calendar day. */
function julianDayAtMidnight(year: number, month: number, day: number): number {
  return Date.UTC(year, month - 1, day) / 86_400_000 + 2440587.5;
}

/** What fixes the altitude of the Sun at an event: a constant, or (for Asr) the declination. */
type Altitude = (latitude: number, declination: number) => number;
const below =
  (degrees: number): Altitude =>
  () =>
    -degrees;
/** Shafi Asr: the shadow of a stick is its noon shadow plus its own length. */
const asr: Altitude = (latitude, declination) =>
  90 - atan2(1 + tan(Math.abs(latitude - declination)), 1);

/**
 * Minutes after 00:00 UTC of the day at which the Sun's centre is at `altitude`, in the morning (`side = -1`) or the
 * evening (`side = 1`), or at transit (`side = 0`). Iterated until the Sun is evaluated at the event itself.
 */
export function eventMinutes(
  date: { year: number; month: number; day: number },
  location: { latitude: number; longitude: number },
  side: -1 | 0 | 1,
  altitude: Altitude = below(0),
): number {
  const midnight = julianDayAtMidnight(date.year, date.month, date.day);
  let minutes = 720 - 4 * location.longitude;
  for (let step = 0; step < 6; step += 1) {
    const { declination, equationOfTime } = sunAt(midnight + minutes / 1440);
    const transit = 720 - 4 * location.longitude - equationOfTime;
    if (side === 0) {
      minutes = transit;
      continue;
    }
    const target = altitude(location.latitude, declination);
    const hourAngle = acos(
      (sin(target) - sin(location.latitude) * sin(declination)) /
        (cos(location.latitude) * cos(declination)),
    );
    minutes = transit + side * 4 * hourAngle;
  }
  return minutes;
}

/** The six instants of a day, each rounded to the nearest minute (half a minute rounds up). */
export function referenceDay(
  date: { year: number; month: number; day: number },
  location: { latitude: number; longitude: number },
): Record<Name, Date> {
  const at = (minutes: number) => {
    const rounded = Math.floor(minutes + 0.5);
    return new Date(Date.UTC(date.year, date.month - 1, date.day) + rounded * 60_000);
  };
  return {
    fajr: at(eventMinutes(date, location, -1, below(19.5))),
    sunrise: at(eventMinutes(date, location, -1, below(50 / 60))),
    dhuhr: at(eventMinutes(date, location, 0)),
    asr: at(eventMinutes(date, location, 1, asr)),
    maghrib: at(eventMinutes(date, location, 1, below(50 / 60))),
    isha: at(eventMinutes(date, location, 1, below(17.5))),
  };
}

const cairo = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Africa/Cairo',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZoneName: 'longOffset',
});

/** The Cairo wall clock of an instant and its offset from UTC, as `['04:46', '+03:00']`. */
export function cairoClock(instant: Date): [string, string] {
  const parts = cairo.formatToParts(instant);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const offset = part('timeZoneName').replace('GMT', '') || '+00:00';
  return [`${part('hour')}:${part('minute')}`, offset];
}

export function render(): string {
  const lines: string[] = [];
  for (const [text, tags] of DAYS) {
    const [year, month, day] = text.split('-').map(Number) as [number, number, number];
    for (const [city, location] of Object.entries(CITIES) as [City, (typeof CITIES)[City]][]) {
      const times = referenceDay({ year, month, day }, location);
      const clocks = NAMES.map((name) => cairoClock(times[name]));
      const offsets = new Set(clocks.map(([, offset]) => offset));
      if (offsets.size !== 1) throw new Error(`${text}: the offset changes during the day`);
      const [offset] = offsets;
      const row = clocks.map(([clock]) => `'${clock}'`).join(', ');
      const printed = PRINTED[text]?.times[city];
      lines.push(
        `  { date: '${text}', city: '${city}', utcOffset: '${offset}', tags: [${tags.map((t) => `'${t}'`).join(', ')}], ` +
          `times: [${row}]${printed ? `, printed: [${printed.map((t) => `'${t}'`).join(', ')}]` : ''} },`,
      );
    }
  }
  const sources = Object.entries(PRINTED)
    .map(([date, { source }]) => `  '${date}': '${source}',`)
    .join('\n');
  const content = `// SPDX-License-Identifier: AGPL-3.0-only
// GENERATED by tools/scripts/prayer-golden.ts (\`pnpm prayer:golden\`); do not edit by hand.
//
// The golden prayer timetable of F5.6 (T5.6-08). \`times\` were computed by an implementation independent of
// \`core/time/prayer.ts\` and of \`adhan\`: the NOAA solar-position equations (Meeus, "Astronomical Algorithms",
// ch. 25) solved per event, with the Egyptian General Authority of Survey parameters (Fajr 19.5°, Isha 17.5°, sunrise
// and sunset 0.833° below the horizon, Shafi Asr, Dhuhr at transit; SPIKE-09). \`printed\` are the times Egyptian
// newspapers printed, quoted in docs/spikes/SPIKE-09.md (sources below). All are the Cairo wall clock at \`utcOffset\`,
// rounded to the minute.

/** F5.6 AC 1: a computed time may differ from a reference by at most this many minutes. */
export const GOLDEN_TOLERANCE_MIN = 1;

export const GOLDEN_CITIES = {
${Object.entries(CITIES)
  .map(
    ([city, { latitude, longitude }]) =>
      `  ${city}: { latitude: ${latitude}, longitude: ${longitude} },`,
  )
  .join('\n')}
} as const;

export type GoldenCity = keyof typeof GOLDEN_CITIES;

/** Why a day is in the table: a printed reference, a season, around a summer-time change, or in Ramadan. */
export type GoldenTag =
  | 'printed'
  | 'season'
  | 'dst-eve'
  | 'dst-start'
  | 'dst-end'
  | 'dst-after'
  | 'ramadan';

/** Fajr, sunrise, Dhuhr, Asr, Maghrib and Isha, \`HH:MM\` on the Cairo wall clock. */
export type GoldenTimes = readonly [string, string, string, string, string, string];

export interface GoldenDay {
  date: string;
  city: GoldenCity;
  utcOffset: '+02:00' | '+03:00';
  tags: readonly GoldenTag[];
  times: GoldenTimes;
  printed?: GoldenTimes;
}

/** The pages the \`printed\` times come from (SPIKE-09). */
export const PRINTED_SOURCES: Readonly<Record<string, string>> = {
${sources}
};

export const GOLDEN_DAYS: readonly GoldenDay[] = [
${lines.join('\n')}
];
`;
  return content;
}

/* v8 ignore start -- the command line: `pnpm prayer:golden` runs it */
if (process.argv[1] === import.meta.filename) {
  const content = render();
  if (process.argv.includes('--check')) {
    if (readFileSync(TARGET, 'utf8') !== content) {
      console.error('timetable.gen.ts is stale: run pnpm prayer:golden');
      process.exit(1);
    }
  } else {
    writeFileSync(TARGET, content);
  }
}
/* v8 ignore stop */
