// SPDX-License-Identifier: AGPL-3.0-only
// What each engine runs for the prayer-time parity check (F5.6 AC 2, T5.6-08): `core/time/prayer.ts` against the
// golden timetable and over the parity inputs of `@dawwen/testing/prayer`. parity/prayer.spec.ts bundles this file
// once and runs the same bundle in Node and in the browser engines, so only the engine differs.
import { prayerTimes } from '@dawwen/core';
import {
  compareWithGolden,
  GOLDEN_CITIES,
  GOLDEN_DAYS,
  orderingViolations,
  parityVector,
  parseDate,
  type TimetableMismatch,
} from '@dawwen/testing/prayer';

export interface ParityReport {
  /** Minutes the engine's zone is behind UTC on 1 January 2026, to show which zone it ran in. */
  zoneOffsetMin: number;
  golden: TimetableMismatch[];
  printed: TimetableMismatch[];
  ordering: string[];
  vector: number[];
}

export function prayerParity(): ParityReport {
  return {
    zoneOffsetMin: new Date(2026, 0, 1).getTimezoneOffset(),
    golden: compareWithGolden(prayerTimes),
    printed: compareWithGolden(prayerTimes, { reference: 'printed' }),
    ordering: GOLDEN_DAYS.flatMap((row) =>
      orderingViolations(prayerTimes(parseDate(row.date), GOLDEN_CITIES[row.city])).map(
        (violation) => `${row.date} ${row.city}: ${violation}`,
      ),
    ),
    vector: parityVector(prayerTimes),
  };
}
