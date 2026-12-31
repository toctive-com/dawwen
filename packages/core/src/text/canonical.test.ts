// SPDX-License-Identifier: AGPL-3.0-only
// 03-ai §7.3 rule 7: one test per step, the offset map, and the two property tests (idempotent; ASCII text that holds
// no number or obfuscated link comes back unchanged).
import { describe, expect, test } from 'vitest';
import { canonicalizeForChecks, toOriginalRange } from './canonical.js';

const canon = (text: string) => canonicalizeForChecks(text).canon;

describe('step 1: NFKC', () => {
  test('Arabic presentation forms and fullwidth digits fold', () => {
    expect(canon('ﻣﻄﻌﻢ')).toBe('مطعم');
    expect(canon('０１０１２３４５６７８')).toBe('01012345678');
    expect(canon('ﬁle')).toBe('file');
  });
});

describe('step 2: invisible characters', () => {
  test.each([
    ['zero-width space', '\u200B'],
    ['zero-width non-joiner', '\u200C'],
    ['zero-width joiner', '\u200D'],
    ['LRM', '\u200E'],
    ['word joiner', '\u2060'],
    ['BOM', '\uFEFF'],
    ['soft hyphen', '\u00AD'],
    ['Arabic letter mark', '\u061C'],
    ['variation selector', '\uFE0F'],
    ['LRI', '\u2066'],
  ])('%s between digits goes', (_name, mark) => {
    expect(canon(`010${mark}1234${mark}5678`)).toBe('01012345678');
  });

  test('a bidi override around a number goes', () => {
    expect(canon('\u202E01012345678\u202C')).toBe('01012345678');
  });

  test('tatweel and tashkeel go inside a URL-like token, not in Arabic words', () => {
    expect(canon('exa\u0640mple.com')).toBe('example.com');
    expect(canon('المطـــعم')).toBe('المطـــعم');
    expect(canon('مَطعم')).toBe('مَطعم');
  });
});

describe('step 3: digits', () => {
  test('Arabic-Indic and Persian digits become 0–9', () => {
    expect(canon('٠١٢٣٤٥٦٧٨٩')).toBe('0123456789');
    expect(canon('۰۱۲۳۴۵۶۷۸۹')).toBe('0123456789');
  });
});

describe('step 4: separators inside digit runs', () => {
  test.each([
    ['010 1234 5678', '01012345678'],
    ['010-1234-5678', '01012345678'],
    ['010.1234.5678', '01012345678'],
    ['(010) 1234_5678', '(01012345678'],
    ['0 1 0 1 2 3 4 5 6 7 8', '01012345678'],
    ['+20 1 0 1234-5678', '01012345678'],
    ['0020 101 234 5678', '01012345678'],
    ['+20 2 2345 6789', '0223456789'],
  ])('%s → %s', (text, expected) => {
    expect(canon(text)).toBe(expected);
  });

  test('a calendar date and a time keep their separators', () => {
    expect(canon('12/5/2026 الساعة 10:30')).toBe('12/5/2026 الساعة 10:30');
    expect(canon('5-12-2026')).toBe('5-12-2026');
  });

  test('two lines do not join', () => {
    expect(canon('1\n2')).toBe('1\n2');
  });
});

describe('step 5: spelled-out digits', () => {
  test.each([
    ['Egyptian', 'صفر واحد صفر واحد اتنين تلاتة اربعة خمسة ستة سبعة تمانية', '01012345678'],
    ['MSA with «و»', 'صفر وواحد وصفر وواحد واثنين وثلاثة', '010123'],
    ['English', 'zero one zero one two three four five six seven eight', '01012345678'],
    [
      'Franco',
      'sefr wahed sefr wahed etneen talata arba3a khamsa setta sab3a tamanya',
      '01012345678',
    ],
    ['with commas', 'zero, one, zero, one, two, three', '010123'],
  ])('%s', (_name, text, expected) => {
    expect(canon(text)).toBe(expected);
  });

  test('fewer than six digit words stay words', () => {
    expect(canon('واحد اتنين تلاتة')).toBe('واحد اتنين تلاتة');
    expect(canon('one two three four five')).toBe('one two three four five');
  });
});

describe('step 6: obfuscated URLs and emails', () => {
  test.each([
    ['hxxp://evil.example.com', 'http://evil.example.com'],
    ['hXXps://evil.example.com', 'https://evil.example.com'],
    ['h**p://evil.example.com', 'http://evil.example.com'],
    ['evil[.]example[.]com', 'evil.example.com'],
    ['evil(dot)example(dot)com', 'evil.example.com'],
    ['example dot com', 'example.com'],
    ['example دوت com', 'example.com'],
    ['example نقطة com', 'example.com'],
    ['www . example . com', 'www.example.com'],
    ['ahmed [at] example.com', 'ahmed@example.com'],
    ['ahmed (at) example dot com', 'ahmed@example.com'],
    ['ahmed at example.com', 'ahmed@example.com'],
    ['ahmed آت example.com', 'ahmed@example.com'],
    ['ahmed @ example.com', 'ahmed@example.com'],
  ])('%s', (text, expected) => {
    expect(canon(text)).toBe(expected);
  });

  test('ordinary sentences stay', () => {
    for (const text of [
      'meet at 10 at home',
      'I am at home. Me too',
      'e.g. this',
      'at the clinic',
    ]) {
      expect(canon(text)).toBe(text);
    }
  });
});

describe('QA of #238: bypasses that must stay closed', () => {
  test.each([
    ['evil([.])com', 'evil.com'],
    ['evil[[.]]com', 'evil.com'],
    ['evil{[.]}com', 'evil.com'],
    ['evil[[[.]]]com', 'evil.com'],
    ['hxxps[:]//evil([.])com/pay', 'https://evil.com/pay'],
  ])('nested obfuscation %s unfolds to a fixed point', (text, expected) => {
    expect(canon(text)).toBe(expected);
    expect(canon(canon(text))).toBe(expected);
  });

  test.each([
    ['en dash', '010–1234–5678'],
    ['U+2010 hyphen', '010‐1234‐5678'],
    ['U+2011 non-breaking hyphen', '010‑1234‑5678'],
    ['em dash', '010—1234—5678'],
    ['minus sign', '010−1234−5678'],
    ['commas', '010,1234,5678'],
    ['a combining mark on every digit', [...'01012345678'].map((d) => `${d}\u0301`).join('')],
    ['an emoji between digits', [...'01012345678'].join('😀')],
    ['a symbol between digits', [...'01012345678'].join('★')],
  ])('%s cannot hide a number', (_name, text) => {
    expect(canon(text)).toBe('01012345678');
  });

  test('a date shape with no real day and month is no date', () => {
    expect(canon('pay to 23/45/6789')).toBe('pay to 23456789');
    expect(canon('99.99.2026')).toBe('99992026');
  });

  test('a real date keeps its separators, in either order and with spaces around them', () => {
    expect(canon('meeting on 12 / 5 / 2026')).toBe('meeting on 12 / 5 / 2026');
    expect(canon('5/31/2026')).toBe('5/31/2026');
    expect(canon('31-12-26')).toBe('31-12-26');
  });

  test('space-grouped thousands count as one number (an owner question on #238: amounts are not exempt)', () => {
    expect(canon('invoice 1 500 000 EGP')).toBe('invoice 1500000 EGP');
  });

  // 03-ai §7.3: the checks run on every text of the pipeline; a 100k-character adversarial input must not stall them.
  // Each takes well under 300 ms on a developer machine; the budget leaves room for a loaded CI runner.
  test.each([
    ['"a." × 50k', 'a.'.repeat(50_000)],
    ['"a-" × 50k + "!"', `${'a-'.repeat(50_000)}!`],
    ['"a" + 100k spaces + "."', `a${' '.repeat(100_000)}.`],
    ['"a [.] " × 20k', 'a [.] '.repeat(20_000)],
    ['"1 " × 50k + "x"', `${'1 '.repeat(50_000)}x`],
    ['"([" × 25k', '(['.repeat(25_000)],
  ])('%s canonicalizes in under 1.5 s', (_name, text) => {
    const started = Date.now();
    canonicalizeForChecks(text);
    expect(Date.now() - started).toBeLessThan(1500);
  });
});

describe('the offset map', () => {
  test('a canonical span leads back to the original obfuscated span', () => {
    const text = 'كلم ٠١٠\u200B١٢٣٤ ٥٦٧٨ بكرة';
    const { canon: out, map } = canonicalizeForChecks(text);
    const at = out.indexOf('01012345678');
    const [start, end] = toOriginalRange(map, at, at + 11);
    expect(text.slice(start, end)).toBe('٠١٠\u200B١٢٣٤ ٥٦٧٨');
  });

  test('a spelled-out number and an obfuscated email map to their whole original spans', () => {
    const text = 'ابعت لـ ahmed [at] example dot com او كلم zero one zero one two three';
    const { canon: out, map } = canonicalizeForChecks(text);
    const email = out.indexOf('ahmed@example.com');
    expect(text.slice(...toOriginalRange(map, email, email + 17))).toBe(
      'ahmed [at] example dot com',
    );
    const number = out.indexOf('010123');
    expect(text.slice(...toOriginalRange(map, number, number + 6))).toBe(
      'zero one zero one two three',
    );
  });

  test('the map has one entry per canonical character and one for the end', () => {
    const { canon: out, map } = canonicalizeForChecks('a\u200Bb ٣');
    expect(out).toBe('ab 3');
    expect(map.starts).toHaveLength(out.length + 1);
    expect(map.ends).toHaveLength(out.length + 1);
    expect(toOriginalRange(map, out.length, out.length)).toEqual([5, 5]);
  });
});

/** A small seeded generator, so a failure prints a case that replays. */
function generator(seed: number) {
  let state = seed;
  return (n: number) => {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    return state % n;
  };
}

describe('properties', () => {
  const tricky = [
    ...'0123456789٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹ .-/()_@[]:',
    '\u200B',
    '\u202E',
    '\u0640',
    'ـ',
    'ﻣ',
    '０',
    ...'abcdhpstwxmo',
    'dot',
    ' at ',
    'hxxp',
    'www',
    '.com',
    'صفر',
    'واحد',
    ' و',
    'zero',
    'one',
    'sefr',
    'نقطة',
    'آت',
    '+20',
    '\n',
    'مطعم',
    // Nested and bracketed obfuscation (QA of #238): every layer must unfold, so the second pass changes nothing.
    ...'{}',
    '[.]',
    '(.)',
    '{.}',
    '[at]',
    '(dot)',
    '[:]',
    '([',
    '])',
    '[[',
    ']]',
    '{[',
    ']}',
    'evil',
    '//',
    '\u0301',
    '😀',
    '–',
    ',',
    '\u2212',
  ];

  test('idempotent: the canonical form of a canonical form is itself', () => {
    const next = generator(7);
    for (let run = 0; run < 5000; run++) {
      const length = next(40);
      let text = '';
      for (let index = 0; index < length; index++) text += tricky[next(tricky.length)];
      const once = canon(text);
      expect(canon(once), JSON.stringify(text)).toBe(once);
    }
  });

  test('ASCII text with no number and no obfuscated link equals its NFKC form', () => {
    const words = ['the', 'meeting', 'is', 'at', 'home', 'call', 'me', 'later', 'ok'];
    const marks = [' ', ' ', ', ', '. ', '! ', '? ', '\n'];
    const next = generator(11);
    for (let run = 0; run < 1000; run++) {
      let text = '';
      for (let index = 0, length = 1 + next(15); index < length; index++) {
        text += words[next(words.length)] + (marks[next(marks.length)] ?? ' ');
      }
      // The vocabulary has "at" and "me" (a TLD), never in the shape of an email or of "word . me".
      expect(canon(text), JSON.stringify(text)).toBe(text.normalize('NFKC'));
    }
  });
});
