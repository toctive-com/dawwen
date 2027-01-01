// SPDX-License-Identifier: AGPL-3.0-only
// The deterministic `extract.datetime` triggers of 03-ai §5.4.3 with a small inline lexicon; the real lexicon is
// exercised in packages/pipeline (rule 2 of 02-architecture §1). F2.4 AC8: confidence plays no part.
import { describe, expect, test } from 'vitest';
import { F2_4_ROWS, fixtureContext, fullSpec } from '../../test/f2-4-rows.js';
import { createSpellingFold } from '../text/spelling-fold.js';
import { createDateScanner, type DateLexiconEntry } from './date-lexicon.js';
import { whenSpecSchema } from './when-spec.js';
import { toWire, type WhenSpecWire } from './when-wire.js';
import { datetimeTriggers } from './when-triggers.js';

const entry = (
  id: string,
  ar: string[],
  facts: DateLexiconEntry['facts'],
  weak = false,
): DateLexiconEntry => ({ id, ar, en: [], franco: [], facts, weak, clitics: false, unit: false });

const scanner = createDateScanner(
  [
    entry('tomorrow', ['بكرة'], [{ field: 'anchor', anchor: 'tomorrow' }]),
    entry('weekday_thu', ['الخميس'], [{ field: 'weekday', weekday: 'thu' }]),
    entry('next', ['الجاي'], [{ field: 'qualifier', qualifier: 'next' }], true),
    entry('before_maghrib', ['قبل المغرب'], [{ field: 'part_of_day', parts: ['before_maghrib'] }]),
  ],
  createSpellingFold([]),
);

const row = (id: string) => {
  const found = F2_4_ROWS.fixtures.find((fixture) => fixture.id === id);
  if (!found) throw new Error(id);
  return found;
};
const wireOf = (id: string, fields: Partial<WhenSpecWire> = {}): WhenSpecWire => ({
  ...toWire(whenSpecSchema.parse(fullSpec(row(id).spec))),
  ...fields,
});
const triggers = (
  id: string,
  when: unknown,
  text: string,
  extra: { remind_at?: unknown; source_quote?: string } = {},
) =>
  datetimeTriggers(
    { when, remind_at: extra.remind_at ?? null, text, source_quote: extra.source_quote ?? text },
    fixtureContext(row(id)),
    scanner,
  );

describe('datetimeTriggers', () => {
  test('a populated, resolvable spec that agrees with the resolver triggers nothing', () => {
    expect(triggers('R01-tomorrow', wireOf('R01-tomorrow'), 'هخلصه بكرة')).toEqual([]);
    expect(triggers('R01-tomorrow', null, 'هخلصه')).toEqual([]);
  });

  test('trigger 1: an inconsistent spec or a raw not in the text', () => {
    const inconsistent = wireOf('R06-weekday', { month_part: 'end' });
    expect(triggers('R06-weekday', inconsistent, 'الخميس')).toEqual([
      {
        kind: 'unresolvable',
        field: 'when',
        issues: ['month_part_without_month', 'weekday_with_month_part'],
      },
    ]);
    expect(triggers('R01-tomorrow', wireOf('R01-tomorrow'), 'هخلصه النهارده')).toContainEqual({
      kind: 'unresolvable',
      field: 'when',
      issues: ['raw_not_found'],
    });
    expect(triggers('R01-tomorrow', { raw: 'بكرة' }, 'بكرة')).toEqual([
      { kind: 'unresolvable', field: 'when', issues: ['schema'] },
    ]);
  });

  test('trigger 2a (F2.4 AC8): «قبل المغرب» with no part of the day runs, whatever the confidence', () => {
    const when = {
      ...wireOf('R01-tomorrow', { raw: 'قبل المغرب', anchor: 'none' }),
      confidence: 0.95,
    };
    const found = triggers('R01-tomorrow', when, 'كلمه قبل المغرب');
    expect(found.map((trigger) => trigger.kind)).toContain('lexicon_miss');
  });

  test('trigger 2b: a date word in the source quote outside every raw', () => {
    const found = triggers('R01-tomorrow', wireOf('R01-tomorrow'), 'هخلصه بكرة وأسلمه الخميس');
    expect(found).toEqual([
      expect.objectContaining({
        kind: 'missed_date',
        mentions: [expect.objectContaining({ text: 'الخميس' })],
      }),
    ]);
  });

  test('trigger 3: the resolver finds an ambiguity the model did not flag, and the reverse', () => {
    // «الخميس الجاي» said on a Wednesday has two readings (R07).
    const near = wireOf('R07-next-weekday-near', { ambiguity_hint: 'none' });
    expect(triggers('R07-next-weekday-near', near, 'الخميس الجاي')).toEqual([
      { kind: 'ambiguity_disagreement', field: 'when', model: 'none', resolver_ambiguous: true },
    ]);
    // Said on a Sunday it is four days away: nothing to ask, so the model's flag disagrees.
    const far = wireOf('R07-next-weekday-far', { ambiguity_hint: 'near_weekday' });
    expect(triggers('R07-next-weekday-far', far, 'الخميس الجاي')).toEqual([
      {
        kind: 'ambiguity_disagreement',
        field: 'when',
        model: 'near_weekday',
        resolver_ambiguous: false,
      },
    ]);
    expect(
      triggers('R07-next-weekday-near', wireOf('R07-next-weekday-near'), 'الخميس الجاي'),
    ).toEqual([]);
  });

  test('remind_at is checked like when, and its raw covers the source quote', () => {
    const remind = wireOf('R06-weekday', { role: 'remind' });
    expect(
      triggers('R06-weekday', wireOf('R01-tomorrow'), 'هخلصه بكرة وفكرني الخميس', {
        remind_at: remind,
      }),
    ).toEqual([]);
    expect(
      triggers('R06-weekday', null, 'فكرني الخميس', {
        remind_at: wireOf('R06-weekday', { weekday: 'none' }),
      }),
    ).toContainEqual({
      kind: 'unresolvable',
      field: 'remind_at',
      issues: ['weekday_anchor_without_weekday'],
    });
  });
});
