// SPDX-License-Identifier: AGPL-3.0-only
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from 'vitest';

const MIGRATIONS = resolve(import.meta.dirname, '../migrations');

interface Journal {
  entries: { idx: number; when: number; tag: string }[];
}
const { entries } = JSON.parse(
  readFileSync(resolve(MIGRATIONS, 'meta/_journal.json'), 'utf8'),
) as Journal;

test('the journal lists every migration once, in the order of its numbers', () => {
  const files = readdirSync(MIGRATIONS)
    .filter((name) => name.endsWith('.sql'))
    .sort();
  expect(entries.map(({ tag }) => `${tag}.sql`)).toEqual(files);
  expect(entries.map(({ idx }) => idx)).toEqual(entries.map((_, index) => index));
});

// Drizzle runs a migration only when its time is later than that of the last one the database ran. A migration that a
// merge renumbered behind newer ones must get a new time, or databases that ran those would skip it.
test('every migration is later than the one before', () => {
  for (const [index, entry] of entries.entries()) {
    if (index > 0) expect(entry.when, entry.tag).toBeGreaterThan(entries[index - 1]?.when ?? 0);
  }
});
