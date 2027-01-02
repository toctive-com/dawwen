// SPDX-License-Identifier: AGPL-3.0-only
// T2.4-90, the expressiveness gate of 03-ai §5.4.2: (1) every fixture of `fixtures/f2_4_rows.json` parses as a
// `WhenSpec` v1; (2) resolving it with the fixture's fixed `now` and settings gives the expected F2.4 result; (3) a
// doc-lint over the F2.4 rule table of E2 fails when a rule row has no fixture, so a new row needs a `WhenSpec` first.
import { describe, expect, test } from 'vitest';
import e2 from '../../../../docs/plan/features/E2-understanding.md?raw';
import { F2_4_ROWS, type FixtureRow, fixtureContext, fullSpec } from '../../test/f2-4-rows.js';
import type { Resolution, ResolvedValue } from './resolution.js';
import { resolveEgyptianExpression, type ResolveResult } from './resolve.js';
import { resolveRecurrence } from './rrule.js';
import { whenSpecIssues, whenSpecSchema } from './when-spec.js';

const { fixtures, unrepresentable } = F2_4_ROWS;

/** The rule row a fixture is for: the `R<nn>` its id starts with. */
const rowOf = (fixture: FixtureRow) => /^R\d\d(?=-)/.exec(fixture.id)?.[0];

/**
 * The live rule ids of the F2.4 table (E2 Behavior 3): rows `| R01 | …`; a retired row is struck through
 * (`| ~~R05~~ |`) and needs no fixture.
 */
function f24RuleIds(markdown: string): string[] {
  const section = /^## F2\.4 [^]*?(?=^## )/m.exec(markdown)?.[0] ?? '';
  return [...section.matchAll(/^\|\s*(?:\*\*)?(R\d{2,3})(?:\*\*)?\s*\|/gm)].map(
    ([, id = '']) => id,
  );
}

/** The ids of the table that have neither a fixture nor a recorded reason why `WhenSpec` v1 cannot say them. */
function rowsWithoutFixture(
  ids: readonly string[],
  covered: ReadonlySet<string>,
  exempt: Readonly<Record<string, string>>,
): string[] {
  return ids.filter((id) => !covered.has(id) && !(id in exempt));
}

/** Instants compare as moments: the fixtures write them in Cairo time, the resolver in UTC. */
function normalized(value: ResolvedValue): ResolvedValue {
  const moment = (text: string) => (text.includes('T') ? new Date(text).toISOString() : text);
  if (value.kind === 'instant') return { kind: 'instant', at: moment(value.at) };
  if (value.kind === 'range')
    return { kind: 'range', start: moment(value.start), end: moment(value.end) };
  return value;
}

/**
 * Resolves a fixture. A recurrence goes through `resolveRecurrence` while `resolveEgyptianExpression` does not yet
 * dispatch to it (the T2.4-06 status note); once it does, the first call answers and the fallback is never taken.
 */
function resolveFixture(fixture: FixtureRow, spec: unknown): ResolveResult {
  const ctx = fixtureContext(fixture);
  const options = fixture.text === undefined ? {} : { text: fixture.text };
  const result = resolveEgyptianExpression(spec, ctx, options);
  const parsed = whenSpecSchema.parse(spec);
  if (!result.ok && result.reason === 'not_implemented' && parsed.recurrence !== null) {
    const recurrence = resolveRecurrence(spec, ctx, options);
    return recurrence.ok ? { ok: true, resolution: recurrence.resolution } : recurrence;
  }
  return result;
}

const resolved = (result: ResolveResult): Resolution => {
  if (!result.ok) throw new Error(`not resolved: ${JSON.stringify(result)}`);
  return result.resolution;
};

describe('the §5.4.2 fixtures (T2.4-90)', () => {
  test('ids are unique and each names a rule row of F2.4', () => {
    const ids = fixtures.map((fixture) => fixture.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const fixture of fixtures) expect(rowOf(fixture), fixture.id).toBeDefined();
  });

  test.each(fixtures.map((fixture) => [fixture.id, fixture] as const))(
    '%s parses as a WhenSpec v1 and passes the consistency checks',
    (_, fixture) => {
      const parsed = whenSpecSchema.strict().safeParse(fullSpec(fixture.spec));
      expect(parsed.error?.issues ?? []).toEqual([]);
      if (parsed.success) expect(whenSpecIssues(parsed.data, fixture.text)).toEqual([]);
    },
  );

  test.each(fixtures.map((fixture) => [fixture.id, fixture] as const))(
    '%s resolves to its F2.4 result',
    (_, fixture) => {
      const { expect: expected } = fixture;
      if (!expected) throw new Error(`${fixture.id} has no expected result`);
      const resolution = resolved(resolveFixture(fixture, fullSpec(fixture.spec)));
      // `toMatchObject`: a recurrence value may carry its series too (T2.4-06).
      expect(normalized(resolution.value)).toMatchObject(normalized(expected.value));
      expect({
        rule: resolution.rule,
        precision: resolution.precision,
        rollover_applied: resolution.rollover_applied,
        confidence: resolution.confidence,
        ambiguity_options: resolution.ambiguity?.options.length ?? 0,
      }).toEqual({
        rule: expected.rule,
        precision: expected.precision,
        rollover_applied: expected.rollover_applied ?? false,
        confidence: expected.confidence ?? 1,
        ambiguity_options: expected.ambiguity_options ?? 0,
      });
    },
  );

  test('the decided defaults have their rows: D-036, D-037, D-097, D-098, D-114 and custom work weeks', () => {
    const ids = new Set(fixtures.map((fixture) => fixture.id));
    for (const id of [
      'R01-tomorrow-before-fajr',
      'R01-today-deadline-before-rollover',
      // D-097: every day a workday, 09:00–21:00, and the per-workspace overrides (AC2, AC11, AC13).
      'R05-end-of-day',
      'R05-end-of-day-friday',
      'R05-end-of-day-workspace-hours',
      'R05-end-of-day-workspace-days-only',
      // D-098: «الأسبوع الجاي» is due Friday.
      'R08-next-week',
      'R08-next-week-deadline',
      'R08-next-week-said-friday',
      'R08-next-week-workspace-sun-thu',
      'R09-end-of-week',
      'R09-end-of-week-without-friday',
      'R09-end-of-week-after-work-hours',
      'R09-end-of-week-five-day-work-week',
      'R09-end-of-week-workspace-overrides-user',
      'R09-end-of-week-work-days-with-gaps',
      'R09-end-of-week-work-days-with-gaps-passed',
      'R10-start-of-next-week',
      'R10-start-of-next-week-said-friday',
      'R10-start-of-next-week-work-days-with-gaps',
    ]) {
      expect(ids, id).toContain(id);
    }
  });
});

describe('the F2.4 doc-lint (T2.4-90)', () => {
  const ids = f24RuleIds(e2);

  test('reads the rule table of E2', () => {
    expect(ids.length).toBeGreaterThanOrEqual(21);
    expect(ids).toContain('R01');
  });

  test('every rule row has a fixture or a recorded reason why WhenSpec v1 cannot say it', () => {
    const covered = new Set(fixtures.map(rowOf).filter((id) => id !== undefined));
    expect(rowsWithoutFixture(ids, covered, unrepresentable)).toEqual([]);
  });

  test('an exemption names a live row that has no fixture', () => {
    const covered = new Set(fixtures.map(rowOf));
    for (const id of Object.keys(unrepresentable)) {
      expect(ids, id).toContain(id);
      expect(covered.has(id), id).toBe(false);
    }
  });

  test('a new row without a fixture fails, a retired one does not', () => {
    const table = [
      '## F2.4 Egyptian date/time expression resolution',
      '| ID | Expression | Resolution |',
      '|---|---|---|',
      '| R01 | بكرة | +1 |',
      '| ~~R02~~ | retired | |',
      '| R22 | بعد المولد | new |',
      '|  **R23**  | bold | new |',
      '## F2.5 next',
    ].join('\n');
    const live = f24RuleIds(table);
    expect(live).toEqual(['R01', 'R22', 'R23']);
    expect(rowsWithoutFixture(live, new Set(['R01']), {})).toEqual(['R22', 'R23']);
  });
});
