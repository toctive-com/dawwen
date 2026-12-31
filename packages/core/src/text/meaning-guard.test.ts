// SPDX-License-Identifier: AGPL-3.0-only
// `checkMeaning` with small stand-in data: the rules of F2.2 Behavior 4 apart from the real word lists, which
// `@dawwen/pipeline` binds and tests (`meaning-guard.test.ts` there).
import { describe, expect, test } from 'vitest';
import { createDateScanner, type DateLexiconEntry } from '../time/date-lexicon.js';
import {
  checkMeaning,
  type MeaningGuardDeps,
  type MeaningGuardInput,
  type MeaningVerdict,
} from './meaning-guard.js';
import { createSpellingFold } from './spelling-fold.js';

const spelling = createSpellingFold([
  { canonical: 'بكرة', variants: ['بكره'] },
  { canonical: '3', variants: ['تلاتة'] },
]);
const lexiconEntry = (id: string, ar: string[], franco: string[] = []): DateLexiconEntry => ({
  id,
  ar,
  en: [],
  franco,
  facts: [{ field: 'anchor', anchor: id as 'tomorrow' }],
  weak: false,
  clitics: true,
  unit: false,
});
const dates = createDateScanner(
  [lexiconEntry('tomorrow', ['بكرة'], ['bokra']), lexiconEntry('today', ['النهارده'])],
  spelling,
);
/** A stand-in for the Franco rendering of the pipeline: two words. */
const render = (text: string) => text.replace(/\b7assan\b/gu, 'حسن').replace(/\bmsh\b/gu, 'مش');

const deps: MeaningGuardDeps = {
  render,
  spelling,
  dates,
  words: {
    fillers: ['يعني'],
    numberWords: ['مية'],
    negation: { free: ['مش', 'لا'], franco: ['mesh'], exceptions: ['مشمش'] },
    englishWords: new Set(['call']),
    correctionMarkers: ['لا', 'قصدي'],
    timeEquivalents: { today_word: 'today' },
  },
  isNumberForm: (token) => /^\d+pm$/u.test(token),
};

const check = (input: Partial<MeaningGuardInput> & Pick<MeaningGuardInput, 'raw' | 'clean'>) =>
  checkMeaning({ replacements: [], ...input }, deps);
const lost = (verdict: MeaningVerdict) =>
  verdict.losses.map(({ class: kind, token }) => `${kind}:${token}`);

describe('checkMeaning', () => {
  test('an unchanged text, or one with only punctuation added, is accepted', () => {
    expect(check({ raw: 'كلم حسن بكرة', clean: 'كلم حسن بكرة.' })).toEqual({
      accepted: true,
      losses: [],
      negations: { raw: 0, clean: 0 },
      unexplained: { removed: [], added: [] },
      unlocated: [],
      untrusted: [],
    });
  });

  test('numbers: digits, number words through the spelling fold, English forms, clitics', () => {
    expect(check({ raw: 'هات تلاتة', clean: 'هات 3' }).accepted).toBe(true);
    expect(lost(check({ raw: 'هات تلاتة', clean: 'هات 4' }))).toEqual(['number:تلاتة']);
    expect(lost(check({ raw: 'مية جنيه', clean: 'جنيه' }))).toEqual(['number:مية']);
    expect(lost(check({ raw: 'at 5pm', clean: 'at' }))).toEqual(['number:5pm', 'time:at 5pm']);
    expect(check({ raw: 'بـ 5', clean: 'ب5' }).accepted).toBe(true);
    expect(lost(check({ raw: '1,500 و 3', clean: '1500 و 3' }))).toEqual(['number:1,500']);
  });

  test('time words come from the date scanner, read on the text as written (Franco forms included)', () => {
    expect(check({ raw: 'كلمه bokra', clean: 'كلمه بكرة' }).accepted).toBe(true);
    expect(check({ raw: 'كلمه لبكره', clean: 'كلمه بكرة' }).accepted).toBe(true);
    expect(lost(check({ raw: 'كلمه بكرة', clean: 'كلمه النهارده' }))).toEqual(['time:بكرة']);
  });

  test('names: listed names with their aliases, and capitalized Latin words that are not English words', () => {
    const names = [{ name: 'حسن', aliases: ['Hassan'] }];
    expect(check({ raw: 'كلم 7assan', clean: 'كلم حسن', names }).accepted).toBe(true);
    expect(check({ raw: 'كلم Hassan', clean: 'كلم لحسن', names }).accepted).toBe(true);
    expect(lost(check({ raw: 'كلم حسن', clean: 'كلم', names }))).toEqual(['name:حسن']);
    expect(lost(check({ raw: 'Call Ahmed', clean: 'call' }))).toEqual(['name:Ahmed']);
    expect(check({ raw: 'Call Ahmed', clean: 'Ahmed' }).accepted).toBe(true);
  });

  test('glossary: a variant and its term are one key, with an article in front or apart', () => {
    const glossary = [{ term: 'meeting', variants: ['ميتنج'] }];
    expect(check({ raw: 'قبل الميتنج', clean: 'قبل الـ meeting', glossary }).accepted).toBe(true);
    expect(lost(check({ raw: 'قبل الميتنج', clean: 'قبل', glossary }))).toEqual([
      'glossary:الميتنج',
    ]);
  });

  test('negation: free tokens, the circumfix less exceptions, Franco, a conjunction in front', () => {
    const count = (raw: string) => check({ raw, clean: '' }).negations.raw;
    expect(count('مش ماعملتش mesh ma3maltsh ومبيردش')).toBe(5);
    expect(count('مشمش ومشمش معاك مش')).toBe(1);
    expect(check({ raw: 'msh fady', clean: 'مش فاضي' }).accepted).toBe(true);
    expect(lost(check({ raw: 'ماعملتش حاجة', clean: 'عملت حاجة' }))).toEqual(['negation:ماعملتش']);
  });

  test('a lost negation that changed form is reported by its last raw marker', () => {
    expect(lost(check({ raw: 'مش ومش', clean: 'مش' }))).toEqual(['negation:ومش']);
  });

  test('self_correction: drops a protected word only when its clean side keeps one of the same class', () => {
    const replacements = [{ raw: 'النهارده لا بكرة', clean: 'بكرة', kind: 'self_correction' }];
    expect(check({ raw: 'النهارده لا بكرة', clean: 'بكرة', replacements }).accepted).toBe(true);
    expect(
      lost(
        check({
          raw: 'النهارده لا بكرة',
          clean: 'تمام',
          replacements: [{ raw: 'النهارده لا بكرة', clean: '', kind: 'self_correction' }],
        }),
      ),
    ).toEqual(['time:النهارده', 'time:بكرة', 'negation:لا']);
    expect(
      lost(
        check({
          raw: 'النهارده لا بكرة',
          clean: 'بكرة',
          replacements: [{ ...replacements[0]!, kind: 'spelling' }],
        }),
      ),
    ).toEqual(['time:النهارده', 'negation:لا']);
  });

  test('a correction is trusted only with a marker inside its raw side, its dropped word before it', () => {
    const correction = (raw: string, clean: string) => ({ raw, clean, kind: 'self_correction' });
    // No marker: «بكرة» is not corrected, it is lost.
    const unmarked = check({
      raw: 'النهارده بكرة',
      clean: 'بكرة',
      replacements: [correction('النهارده بكرة', 'بكرة')],
    });
    expect(lost(unmarked)).toEqual(['time:النهارده']);
    expect(unmarked.untrusted).toHaveLength(1);
    // The marker at an edge marks nothing.
    expect(
      check({ raw: 'لا بكرة', clean: 'بكرة', replacements: [correction('لا بكرة', 'بكرة')] })
        .accepted,
    ).toBe(false);
    // The dropped word after the marker: the speaker kept it.
    expect(
      check({
        raw: 'النهارده لا بكرة',
        clean: 'النهارده',
        replacements: [correction('النهارده لا بكرة', 'النهارده')],
      }).accepted,
    ).toBe(false);
  });

  test('a correction applies once: a second copy of the word it replaces is still a loss', () => {
    const verdict = check({
      raw: '3 لا مية و 3',
      clean: 'مية و',
      replacements: [{ raw: '3 لا مية', clean: 'مية', kind: 'self_correction' }],
    });
    expect(lost(verdict)).toEqual(['number:3']);
  });

  test('format characters do not split words', () => {
    expect(lost(check({ raw: 'م\u200Cش هروح', clean: 'هروح' }))).toEqual(['negation:مش']);
    expect(check({ raw: 'كلمه\u200F بكرة', clean: 'كلمه بكرة' }).accepted).toBe(true);
  });

  test('Arabic decimal and thousands separators are the Latin ones', () => {
    expect(check({ raw: '٢٬٧٥٠ جنيه', clean: '2,750 جنيه' }).accepted).toBe(true);
    expect(check({ raw: '٢٫٥ كيلو', clean: '2.5 كيلو' }).accepted).toBe(true);
    expect(lost(check({ raw: '٢٬٧٥٠ جنيه', clean: '2,700 جنيه' }))).toEqual(['number:٢٬٧٥٠']);
  });

  test('a replacement is used only when both sides are found in their texts', () => {
    const verdict = check({
      raw: 'كلمه بكرة',
      clean: 'كلمه بعدين',
      replacements: [{ raw: 'بكرة', clean: 'بعد بكرة', kind: 'self_correction' }],
    });
    expect(verdict.unlocated).toHaveLength(1);
    expect(lost(verdict)).toEqual(['time:بكرة']);
  });

  test('the edit report leaves out fillers, located replacements and Franco spans', () => {
    const verdict = check({
      raw: 'يعني اشتري عيش wa gebna',
      clean: 'اشتري خبز وجبنة',
      replacements: [{ raw: 'عيش', clean: 'خبز', kind: 'spelling' }],
      francoSpans: [{ franco: 'wa gebna', arabic: 'وجبنة' }],
    });
    expect(verdict.unexplained).toEqual({ removed: [], added: [] });
    expect(check({ raw: 'اشتري عيش', clean: 'اشتري لبن' }).unexplained).toEqual({
      removed: ['عيش'],
      added: ['لبن'],
    });
  });

  test('the edit report is skipped for texts too long to diff; the decision is not', () => {
    const long = Array.from({ length: 2100 }, () => 'كلمة').join(' ');
    const verdict = check({ raw: `${long} مش`, clean: long });
    expect(verdict.unexplained).toBeUndefined();
    expect(verdict.accepted).toBe(false);
  });
});
