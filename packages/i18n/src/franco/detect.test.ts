// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import {
  classifyFrancoToken,
  detectFranco,
  FRANCO_DIGIT_LETTERS,
  type FrancoRule,
  francoLexiconEntry,
  francoTokensOf,
  hasFrancoSpan,
  isFrancoToken,
} from './detect.js';
import { ENGLISH_SUFFIXES, englishForm, isCodeLike } from './english.js';
import { FRANCO_CASES } from './franco.fixtures.js';
import { FRANCO_LEXICON } from './lexicon.js';

const spanTexts = (text: string, glossary?: string[]) =>
  detectFranco(text, glossary ? { glossary } : {}).spans.map((span) => span.text);

describe('the fixture table', () => {
  test.each(FRANCO_CASES.map((each) => [each.group, each.text, each.spans] as const))(
    '%s: %j has the spans %j',
    (_group, text, spans) => {
      expect(spanTexts(text)).toEqual(spans);
    },
  );

  test('has the cases AC11 and T2.2-02 ask for', () => {
    const count = (group: string) => FRANCO_CASES.filter((each) => each.group === group).length;
    expect(FRANCO_CASES.length).toBeGreaterThanOrEqual(150);
    expect(count('english_alphanumeric')).toBeGreaterThanOrEqual(30);
    expect(count('digit_free')).toBeGreaterThanOrEqual(20);
    // Digit-free cases really have no digit.
    for (const each of FRANCO_CASES.filter((item) => item.group === 'digit_free')) {
      expect(each.text).not.toMatch(/\d/u);
    }
    // Every digit letter is in a flagged case.
    for (const digit of FRANCO_DIGIT_LETTERS) {
      expect(FRANCO_CASES.some((each) => each.spans.some((span) => span.includes(digit)))).toBe(
        true,
      );
    }
  });

  test('precision and recall of the spans are 1 on the table', () => {
    let truePositive = 0;
    let falsePositive = 0;
    let falseNegative = 0;
    for (const each of FRANCO_CASES) {
      const found = spanTexts(each.text);
      truePositive += found.filter((span) => each.spans.includes(span)).length;
      falsePositive += found.filter((span) => !each.spans.includes(span)).length;
      falseNegative += each.spans.filter((span) => !found.includes(span)).length;
    }
    expect(truePositive / (truePositive + falsePositive)).toBe(1);
    expect(truePositive / (truePositive + falseNegative)).toBe(1);
    // Per text: Franco vs not Franco.
    const flaggedRight = FRANCO_CASES.filter(
      (each) => hasFrancoSpan(each.text) === each.spans.length > 0,
    );
    expect(flaggedRight).toHaveLength(FRANCO_CASES.length);
  });
});

describe('one token', () => {
  test.each<[string, 'franco' | 'english' | 'latin', FrancoRule]>([
    ['7assan', 'franco', 'digit_letter'],
    ['a3mel', 'franco', 'lexicon'],
    ['3ayez', 'franco', 'lexicon'],
    ['5alas', 'franco', 'lexicon'],
    ['m3', 'franco', 'lexicon'],
    ['3nd', 'franco', 'lexicon'],
    ['3l', 'franco', 'lexicon'],
    ['la2', 'franco', 'lexicon'],
    ['mawdoo3', 'franco', 'lexicon'],
    ['esbo3', 'franco', 'lexicon'],
    ['rag3', 'franco', 'digit_letter'],
    ["sho3'l", 'franco', 'lexicon'],
    ['sho3’l', 'franco', 'lexicon'],
    ["3'ali", 'franco', 'digit_letter'],
    ['6ayara', 'franco', 'digit_letter'],
    ['8alya', 'franco', 'digit_letter'],
    ['9a7by', 'franco', 'digit_letter'],
    ['bokra', 'franco', 'lexicon'],
    ['BOKRA', 'franco', 'lexicon'],
    ['el', 'franco', 'lexicon'],
    ['mesh', 'franco', 'lexicon'],
    ['5pm', 'english', 'clock_time'],
    ['9am', 'english', 'clock_time'],
    ['5:30pm', 'english', 'clock_time'],
    ['7p.m', 'english', 'clock_time'],
    ['3rd', 'english', 'ordinal'],
    ['2nd', 'english', 'ordinal'],
    ['11th', 'english', 'ordinal'],
    ['21st', 'english', 'ordinal'],
    ['8GB', 'english', 'unit'],
    ['5k', 'english', 'unit'],
    ['3x', 'english', 'unit'],
    ['3D', 'english', 'unit'],
    ['5G', 'english', 'unit'],
    ['2FA', 'english', 'unit'],
    ['30min', 'english', 'unit'],
    ['v2', 'english', 'version'],
    ['v2.1', 'english', 'version'],
    ['iOS17', 'english', 'version'],
    ['python3.12', 'english', 'version'],
    ['iphone15pro', 'english', 'version'],
    ['covid-19', 'english', 'version'],
    ['$5', 'english', 'currency'],
    ['€20', 'english', 'currency'],
    ['5egp', 'english', 'currency'],
    ['usd20', 'english', 'currency'],
    ['B2B', 'english', 'alphanumeric'],
    ['e2e', 'english', 'alphanumeric'],
    ['7up', 'english', 'alphanumeric'],
    ['i18n', 'english', 'alphanumeric'],
    ['meeting', 'english', 'dictionary'],
    ['SKU-2391', 'english', 'code'],
    ['AB7342', 'english', 'code'],
    ['xK9', 'english', 'code'],
    ['mp3', 'english', 'alphanumeric'],
    ['ps5', 'english', 'version'],
    ['gx5', 'english', 'code'],
    ['win10', 'english', 'version'],
    ['room7', 'english', 'code'],
    ['abc12', 'english', 'code'],
    ['3st', 'english', 'english_suffix'],
    ['3am', 'english', 'clock_time'],
    ['Hassan', 'latin', 'none'],
    ['Kahwet', 'latin', 'none'],
    ['a11y', 'english', 'alphanumeric'],
    ['x1y', 'latin', 'none'],
  ])('%j is %s by %s', (token, kind, rule) => {
    const verdict = classifyFrancoToken(token);
    expect([verdict.kind, verdict.rule]).toEqual([kind, rule]);
  });

  test('a lexicon hit carries its Arabic form', () => {
    expect(classifyFrancoToken('bokra')).toMatchObject({ arabic: 'بكرة', weak: false });
    expect(classifyFrancoToken('El')).toMatchObject({ arabic: 'الـ', weak: true });
    expect(classifyFrancoToken('m3')).toMatchObject({ arabic: 'مع', weak: false });
    expect(classifyFrancoToken('7assan').arabic).toBeUndefined();
  });

  test('weak: marked, short and digit-free, or an English word too', () => {
    expect(francoLexiconEntry('ana')?.weak).toBe(true); // marked
    expect(francoLexiconEntry('bs')?.weak).toBe(true); // short
    expect(francoLexiconEntry('mesh')?.weak).toBe(true); // English
    expect(francoLexiconEntry('law')?.weak).toBe(true);
    expect(francoLexiconEntry('msh')?.weak).toBe(false);
    expect(francoLexiconEntry('m3')?.weak).toBe(false); // a digit letter is never ambiguous
    expect(francoLexiconEntry('bokra')?.weak).toBe(false);
    expect(francoLexiconEntry('meeting')).toBeUndefined();
  });

  test('isFrancoToken follows the verdict', () => {
    expect(isFrancoToken('7assan')).toBe(true);
    expect(isFrancoToken('B2B')).toBe(false);
    expect(isFrancoToken('Hassan')).toBe(false);
  });

  test('the suffix rule uses the suffixes of Behavior 2', () => {
    expect(ENGLISH_SUFFIXES).toEqual(
      expect.arrayContaining(['am', 'pm', 'st', 'nd', 'rd', 'th', 'kb', 'gb', 'x', 'd', 'g', 'fa']),
    );
    for (const suffix of ENGLISH_SUFFIXES) {
      expect(classifyFrancoToken(`9${suffix}`).kind).toBe('english');
    }
  });

  test('English forms and codes, apart', () => {
    expect(englishForm('3nd')).toBeUndefined(); // not an ordinal: 3rd
    expect(englishForm('12th')).toBe('ordinal');
    expect(englishForm('es2al')).toBeUndefined();
    expect(isCodeLike('word')).toBe(false);
    expect(isCodeLike('mawdoo3')).toBe(false);
    expect(isCodeLike('inv_22')).toBe(true);
  });
});

describe('the span rule', () => {
  test('a lone weak or guarded token makes no span, a lone strong one does', () => {
    expect(spanTexts('el')).toEqual([]);
    expect(spanTexts('B2B')).toEqual([]);
    expect(spanTexts('7assan')).toEqual(['7assan']);
  });

  test('≥ 50 % of a run of ≤ 3 words, else ≥ 2 Franco tokens', () => {
    expect(spanTexts('7assan 5pm')).toEqual(['7assan']);
    expect(spanTexts('call 7assan now')).toEqual([]);
    expect(spanTexts('call me 7assan now')).toEqual([]);
    expect(spanTexts('call 7assan and 5aled now')).toEqual(['7assan and 5aled']);
  });

  test('weak tokens count toward 2 but never alone', () => {
    expect(spanTexts('el meeting')).toEqual([]);
    expect(spanTexts('el ana')).toEqual([]);
    expect(spanTexts('el meeting bokra')).toEqual(['el meeting bokra']);
  });

  test('Arabic words, line breaks and the end of a sentence end a run', () => {
    expect(spanTexts('7assan. call me back tomorrow')).toEqual(['7assan']);
    expect(spanTexts('call me back tomorrow 7assan')).toEqual([]);
    expect(spanTexts('call me back.\nbokra el sob7')).toEqual(['bokra el sob7']);
    expect(spanTexts('lazem\nnekallem')).toEqual(['lazem', 'nekallem']);
    expect(spanTexts('lazem حسن nekallem')).toEqual(['lazem', 'nekallem']);
  });

  test('numbers and signs neither count nor end a run', () => {
    expect(spanTexts('3 7assan 4')).toEqual(['7assan']);
    expect(spanTexts('lazem - nekallem')).toEqual(['lazem - nekallem']);
  });

  test('offsets point into the text as typed', () => {
    const text = '  «ana 3ayez» a2abel (7assan)!';
    const { spans, tokens } = detectFranco(text);
    expect(spans).toHaveLength(1);
    const [span] = spans;
    expect(text.slice(span?.start, span?.end)).toBe('ana 3ayez» a2abel (7assan');
    for (const token of tokens) expect(text.slice(token.start, token.end)).toBe(token.text);
    expect(span?.tokens.map((token) => token.text)).toEqual(['ana', '3ayez', 'a2abel', '7assan']);
  });
});

describe('the glossary', () => {
  test('a glossary term is English', () => {
    expect(spanTexts('Fady Store bokra')).toEqual(['Fady Store bokra']);
    expect(spanTexts('Fady Store', ['fady'])).toEqual([]);
    expect(classifyFrancoToken('Fady', { glossary: ['FADY'] })).toMatchObject({
      kind: 'english',
      rule: 'glossary',
    });
  });

  test('a term of several words covers those words in a row', () => {
    expect(spanTexts('kalem el sewedy', ['el Sewedy'])).toEqual([]);
    expect(spanTexts('kalem el sewedy bokra', ['el Sewedy'])).toEqual(['kalem el sewedy bokra']);
    expect(spanTexts('el bokra', ['el Sewedy'])).toEqual(['el bokra']);
    // A glossary of one word only, or of blanks, changes nothing else.
    expect(spanTexts('7assan', ['  ', 'invoice'])).toEqual(['7assan']);
  });
});

describe('the D-065 title check', () => {
  test('lists the Franco tokens left in a title', () => {
    expect(francoTokensOf('ابعت الـ invoice لحسن')).toEqual([]);
    expect(francoTokensOf('Call Hassan 5pm')).toEqual([]);
    expect(francoTokensOf('B2B invoice for Q3')).toEqual([]);
    expect(francoTokensOf('ابعت el invoice l 7assan').map((token) => token.text)).toEqual([
      'el',
      'l',
      '7assan',
    ]);
  });
});

describe('the lexicon', () => {
  const forms = FRANCO_LEXICON.flatMap((entry) => entry.forms);

  test('every spelling is lower case Latin, digit letters or the apostrophe of 3', () => {
    for (const form of forms) expect(form).toMatch(/^[a-z0-9']+$/u);
  });

  test('a spelling belongs to one entry', () => {
    expect(new Set(forms).size).toBe(forms.length);
  });

  test('every Arabic form is Arabic script', () => {
    for (const entry of FRANCO_LEXICON) {
      // Letters of Arabic script, spaces, and the tatweel of «الـ».
      expect(entry.arabic).toMatch(/^[\p{Script=Arabic}\u0640 ]+$/u);
    }
  });

  test('every spelling is Franco, never guarded out as English', () => {
    for (const form of forms) expect(isFrancoToken(form)).toBe(true);
  });

  test('uses only the digit letters of the detector', () => {
    for (const form of forms) {
      for (const digit of form.match(/\d/gu) ?? []) {
        expect([...FRANCO_DIGIT_LETTERS, '4']).toContain(digit);
      }
    }
  });
});

describe('long adversarial input', () => {
  // CodeQL js/polynomial-redos: a chunk of many signs once made the trailing-sign pattern quadratic. The bound is
  // generous so a slow runner does not flake; the quadratic pattern took seconds on such input.
  const LIMIT_MS = 2000;
  const N = 50_000;

  test.each([
    ['$ run', '$'.repeat(N)],
    ['letter, $ run, letter', `a${'$'.repeat(N)}a`],
    ['$ run then a sign', `${'$'.repeat(N)}!x`],
    ['apostrophes', `7${"'".repeat(N)}`],
    ['signs between words', `${'(«'.repeat(N)}7assan${'»)'.repeat(N)}`],
    ['one long word', `a${'3a'.repeat(N)}`],
    ['many short words', '7assan $$ '.repeat(N)],
  ])('%s finishes quickly', (_name, text) => {
    const started = Date.now();
    detectFranco(text);
    expect(Date.now() - started).toBeLessThan(LIMIT_MS);
  });

  test('a single long token is classified quickly, and is not Franco', () => {
    const started = Date.now();
    for (const token of [
      `${'a'.repeat(N)}1`,
      `${'1'.repeat(N)}x`,
      `v${'1.'.repeat(N)}`,
      '3a'.repeat(N),
    ]) {
      expect(classifyFrancoToken(token).kind).not.toBe('franco');
    }
    expect(Date.now() - started).toBeLessThan(LIMIT_MS);
  });

  test('a chunk longer than a word is not a token, signs around a word are trimmed', () => {
    expect(detectFranco(`${'7assan'.repeat(20)} bokra`).tokens.map((token) => token.text)).toEqual([
      'bokra',
    ]);
    expect(detectFranco("$$7assan$$ sho3' ")).toMatchObject({
      tokens: [{ text: '$$7assan' }, { text: "sho3'" }],
    });
    expect(detectFranco('🙂7assan🙂').tokens.map((token) => token.text)).toEqual(['7assan']);
  });
});
