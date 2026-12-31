// SPDX-License-Identifier: AGPL-3.0-only
// F5.6 AC 2 (T5.6-08): the prayer times are the same instants in every browser engine as in Node, in several zones,
// and each engine passes the golden timetable on its own. Hermes runs the same checks on a phone through the
// on-device core-parity screen (06-quality §2.1, T0.7-22).
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { expect, test } from '@playwright/test';
import { build } from 'esbuild';
import type { ParityReport } from './entry';

const GLOBAL = 'dawwenPrayerParity';

// One bundle for every engine. Sources, not `dist`, so it needs no build; no down-levelling, so each engine runs the
// code as written.
const bundle = build({
  entryPoints: [join(__dirname, 'entry.ts')],
  bundle: true,
  write: false,
  format: 'iife',
  globalName: GLOBAL,
  platform: 'neutral',
  mainFields: ['module', 'main'],
  conditions: ['@dawwen/source'],
  target: 'esnext',
  logLevel: 'silent',
}).then(({ outputFiles }) => outputFiles[0]?.text ?? '');

/** The bundle in a fresh Node context of this process, whose zone `TZ` sets. */
async function inNode(zone: string): Promise<ParityReport> {
  const previous = process.env['TZ'] as string | undefined;
  process.env['TZ'] = zone;
  try {
    const context: Record<string, unknown> = {};
    runInNewContext(`${await bundle}; globalThis.report = ${GLOBAL}.prayerParity();`, context);
    // Through JSON, as from the browser, so both sides compare as plain data.
    return JSON.parse(JSON.stringify(context['report'])) as ParityReport;
  } finally {
    if (previous === undefined) delete process.env['TZ'];
    else process.env['TZ'] = previous;
  }
}

// Cairo with its summer time, both sides of Greenwich and of the date line.
const ZONES = ['Africa/Cairo', 'UTC', 'America/Los_Angeles', 'Pacific/Kiritimati'] as const;

for (const zone of ZONES) {
  test.describe(`in ${zone}`, () => {
    test.use({ timezoneId: zone });

    test('[F5.6-AC2] gives the instants of Node and passes the golden timetable', async ({
      page,
    }) => {
      const node = await inNode(zone);
      await page.setContent('<!doctype html><title>Prayer parity</title>');
      await page.addScriptTag({ content: await bundle });
      const browser = await page.evaluate(
        (name) =>
          (globalThis as unknown as Record<string, { prayerParity: () => ParityReport }>)[
            name
          ]?.prayerParity(),
        GLOBAL,
      );
      if (!browser) throw new Error('The bundle did not load');

      // Each side really ran in the zone, and the comparison is not empty.
      expect(browser.zoneOffsetMin).toBe(node.zoneOffsetMin);
      expect(node.vector.length).toBeGreaterThan(5_000);

      expect(browser.golden, 'golden timetable (±1 min)').toEqual([]);
      expect(browser.printed, 'times printed in Egypt (±1 min)').toEqual([]);
      expect(browser.ordering, 'Fajr < Sunrise < Dhuhr < Asr < Maghrib < Isha').toEqual([]);
      expect(node.golden).toEqual([]);

      const differences = browser.vector.flatMap((minute, index) =>
        minute === node.vector[index] ? [] : [{ index, browser: minute, node: node.vector[index] }],
      );
      expect(differences, 'instants that differ from Node').toEqual([]);
      expect(browser.vector).toHaveLength(node.vector.length);
    });
  });
}
