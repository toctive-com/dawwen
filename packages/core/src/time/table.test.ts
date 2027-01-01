// SPDX-License-Identifier: AGPL-3.0-only
// The F2.4 table tests (T2.4-08, F2.4 AC1): every case of `table/`, each named after its rule row `R01…R21`.
// `pnpm --filter @dawwen/mobile parity:hermes` runs the same cases inside Hermes.
import { describe, expect, test } from 'vitest';
import { date } from './table/harness.js';
import { checkCase, runTable, TABLE_CASES, type TableCase } from './table/index.js';

const RULES = Array.from({ length: 21 }, (_, index) => `R${String(index + 1).padStart(2, '0')}`);

describe('F2.4 rule table', () => {
  test.each(TABLE_CASES.map((row) => [`[${row.rule}] ${row.title}`, row] as const))(
    '%s',
    (_, row) => {
      expect(checkCase(row)).toEqual([]);
    },
  );
});

describe('the table itself', () => {
  test('[F2.4-AC1] has at least 300 cases covering every row R01…R21', () => {
    expect(TABLE_CASES.length).toBeGreaterThanOrEqual(300);
    const counts = new Map<string, number>();
    for (const { rule } of TABLE_CASES) counts.set(rule, (counts.get(rule) ?? 0) + 1);
    for (const rule of RULES) expect(counts.get(rule) ?? 0, rule).toBeGreaterThanOrEqual(5);
  });

  test('test names are unique, so a failure points at one case', () => {
    const names = TABLE_CASES.map(({ rule, title }) => `${rule} ${title}`);
    expect(new Set(names).size).toBe(names.length);
  });

  const sunday: TableCase = {
    rule: 'R01',
    title: 'self-check',
    now: '2027-01-10T10:00:00+02:00',
    spec: { raw: 'بكرة', anchor: 'tomorrow' },
    expected: { value: date('2027-01-11') },
  };

  test('a wrong value, rule, precision or refusal is reported', () => {
    expect(checkCase(sunday)).toEqual([]);
    expect(checkCase({ ...sunday, expected: { value: date('2027-01-12') } })).toHaveLength(1);
    expect(checkCase({ ...sunday, rule: 'R06' })).toHaveLength(1);
    expect(
      checkCase({ ...sunday, expected: { value: date('2027-01-11'), precision: 'week' } }),
    ).toHaveLength(1);
    expect(checkCase({ ...sunday, expected: { refused: 'invalid' } })).toHaveLength(1);
    expect(
      checkCase({ ...sunday, expected: { value: date('2027-01-11'), ambiguity: [] } }),
    ).toHaveLength(1);
  });

  test('`runTable` lists the failures, as the Hermes run prints them', () => {
    const wrong = { ...sunday, title: 'wrong', expected: { value: date('2027-01-12') } };
    expect(runTable([sunday, wrong])).toEqual({
      total: 2,
      failures: [{ rule: 'R01', title: 'wrong', problems: [expect.stringContaining('value')] }],
    });
  });
});
