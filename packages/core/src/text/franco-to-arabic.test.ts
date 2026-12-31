// SPDX-License-Identifier: AGPL-3.0-only
// F2.2 Behavior 2a: the Franco renderer. The detector is in packages/i18n, so these tests build its spans by hand; the
// pipeline tests (`packages/pipeline/src/text/franco.test.ts`) run the two together.
import { describe, expect, test } from 'vitest';
import {
  type FrancoRenderSpan,
  type FrancoRenderToken,
  francoDigitsToArabic,
  francoToArabic,
} from './franco-to-arabic.js';

type Word = string | readonly [string, FrancoRenderToken['kind'], string?];

/** One span over `words`, found in `text` in order. A bare string is a Franco word with no lexicon form. */
function spanOf(text: string, words: readonly Word[], from = 0): FrancoRenderSpan {
  let cursor = from;
  const tokens = words.map((word): FrancoRenderToken => {
    const [value, kind, arabic] = typeof word === 'string' ? [word, 'franco' as const] : word;
    const start = text.indexOf(value, cursor);
    if (start < 0) throw new Error(`"${value}" is not in "${text}" after ${String(cursor)}`);
    cursor = start + value.length;
    return { text: value, start, end: cursor, kind, ...(arabic ? { arabic } : {}) };
  });
  return { tokens };
}

const lex = (word: string, arabic: string): Word => [word, 'franco', arabic];
const en = (word: string): Word => [word, 'english'];
const latin = (word: string): Word => [word, 'latin'];

const ARABIC_ONLY = /^[\p{Script=Arabic} ]+$/u;

describe('francoDigitsToArabic: the digit-letter map (Behavior 2a (iii))', () => {
  test.each([
    // Digit letters.
    ['3nd', 'عند'],
    ['b3d', 'بعد'],
    ['ba3d', 'بعد'],
    ['7elw', 'حلو'],
    ['5edmet', 'خدمت'],
    ['m5zn', 'مخزن'],
    ['6ab5', 'طبخ'],
    ['8sl', 'غسل'],
    ['9alb', 'قلب'],
    ['4rb', 'شرب'],
    ["3'ali", undefined],
    ["3'sl", 'غسل'],
    ["7'ls", 'خلس'],
    ["9'rb", 'ضرب'],
    ['3’sl', 'غسل'],
    // Digraphs.
    ['sho3l', 'شعل'],
    ['khls', 'خلس'],
    ['ghsl', 'غسل'],
    ["sho3'l", 'شغل'],
    // Initial vowels and hamza.
    ['a3mel', 'أعمل'],
    ['e3mel', 'اعمل'],
    ['i3mel', 'اعمل'],
    ['o3bor', undefined],
    ['os3d', 'أسعد'],
    ['2ard', 'أرد'],
    ['aa5er', 'آخر'],
    ['ee3sh', 'إيعش'],
    ['oo3d', 'أوعد'],
    // Short vowels dropped before two consonants, and e before a last consonant.
    ['ma3rafsh', 'معرفش'],
    ['ha3mel', 'هعمل'],
    ['hab3at', undefined],
    ['nefsy', 'نفسي'],
    ['3omry', 'عمري'],
    ['bekkallem', 'بكلم'],
    ['m7tageen', undefined],
    ['ye3mel', 'يعمل'],
    ['bet3mel', 'بتعمل'],
    ['mesh3arf', 'مشعرف'],
    // e in an open syllable is short; i there is long.
    ['3eleb', 'علب'],
    ['ke7ir', undefined],
    ['biti', 'بيتي'],
    // Long vowels written twice.
    ['3aaref', 'عارف'],
    ['mawdoo3', 'مودوع'],
    ['3eid', 'عيد'],
    ['7eet', 'حيت'],
    ['3ouz', 'عوز'],
    ['meyye7', 'ميح'],
    // Final vowels.
    ['7obbi', 'حبي'],
    ['ba3do', 'بعدو'],
    ['3amalu', undefined],
    ['3ndy', 'عندي'],
    // A doubled letter is written once; a final 2 is ء.
    ['7ass', 'حس'],
    ['bed2', 'بدء'],
    ['7u', 'حو'],
  ])('%s → %s', (word, arabic) => {
    expect(francoDigitsToArabic(word)).toBe(arabic);
  });

  // Words whose reading is not certain stay Latin (Behavior 2a (v)).
  test.each([
    ['7aga', 'a before one consonant: حاجة or حجة'],
    ['7assan', 'final a before a consonant: حسن or حسان'],
    ['yom', 'o before the last consonant: يوم or يم'],
    ['keda', 'final a: ة, ا, ى or ه'],
    ['ba3de', 'final e'],
    ['so2al', 'a 2 inside a word: ء or ق'],
    ['2a2ra', 'a 2 inside a word'],
    ['7aaal', 'three vowels in a row'],
    ['3ai6', 'ai is two readings'],
    ['th3lb', 'th: ث or ت+ه'],
    ['dh3', 'dh: ذ or د+ه'],
    ['3ch', 'ch'],
    ['p3', 'p'],
    ['v3', 'v'],
    ['x3', 'x'],
    ['c3', 'c'],
    ['3010', 'digits that are numbers'],
    ['10m3', 'a 1 or a 0'],
    ['é3', 'a letter outside a-z'],
    ['3-3', 'a sign inside the word'],
    ['aei', 'no consonant'],
    ['', 'empty'],
  ])('%s stays Latin (%s)', (word) => {
    expect(francoDigitsToArabic(word)).toBeUndefined();
  });

  test('ignores case', () => {
    expect(francoDigitsToArabic('MA3RAFSH')).toBe('معرفش');
    expect(francoDigitsToArabic('Ha3mel')).toBe('هعمل');
  });
});

describe('francoToArabic (Behavior 2a)', () => {
  test('(i) lexicon words take their fixed form; English words stay Latin', () => {
    const text = 'el meeting m3 el client';
    const span = spanOf(text, [
      lex('el', 'الـ'),
      en('meeting'),
      lex('m3', 'مع'),
      lex('el', 'الـ'),
      en('client'),
    ]);
    const result = francoToArabic(text, [span]);
    expect(result.text).toBe('الـ meeting مع الـ client');
    expect(result.unrendered).toEqual([]);
    expect(result.rendered.map(({ franco, arabic, rule }) => [franco, arabic, rule])).toEqual([
      ['el', 'الـ', 'lexicon'],
      ['m3', 'مع', 'lexicon'],
      ['el', 'الـ', 'lexicon'],
    ]);
  });

  test('(ii) an alias renders as the Arabic name; it wins over the digit map, the lexicon wins over it', () => {
    const text = 'kallem 7assan bokra';
    const span = spanOf(text, [lex('kallem', 'كلم'), '7assan', lex('bokra', 'بكرة')]);
    const aliases = [
      { alias: '7assan', arabic: 'حسن' },
      { alias: 'bokra', arabic: 'بكرى' },
    ];
    const result = francoToArabic(text, [span], { aliases });
    expect(result.text).toBe('كلم حسن بكرة');
    expect(result.rendered.map((piece) => piece.rule)).toEqual(['lexicon', 'alias', 'lexicon']);
  });

  test('(ii) aliases ignore case and curly apostrophes, and match Latin names', () => {
    const text = '7ASSAN w Mona 3’amr';
    const span = spanOf(text, ['7ASSAN', lex('w', 'و'), latin('Mona'), '3’amr']);
    const aliases = [
      { alias: '7assan', arabic: 'حسن' },
      { alias: 'mona', arabic: 'منى' },
      { alias: "3'amr", arabic: 'غمر' },
    ];
    expect(francoToArabic(text, [span], { aliases }).text).toBe('حسن و منى غمر');
  });

  test('(ii) an alias of several words comes before the words alone', () => {
    const text = 'roo7 el ma3adi bokra';
    const span = spanOf(text, [
      lex('roo7', 'روح'),
      lex('el', 'الـ'),
      'ma3adi',
      lex('bokra', 'بكرة'),
    ]);
    const aliases = [{ alias: 'El  Ma3adi', arabic: 'المعادي' }];
    const result = francoToArabic(text, [span], { aliases });
    expect(result.text).toBe('روح المعادي بكرة');
    expect(result.rendered[1]).toEqual({
      franco: 'el ma3adi',
      start: 5,
      end: 14,
      arabic: 'المعادي',
      rule: 'alias',
    });
  });

  test('(ii) an alias of several words needs its words in a row, with no English word or line in between', () => {
    const aliases = [{ alias: 'el ma3adi', arabic: 'المعادي' }];
    const broken = 'el,\nma3adi bokra';
    const span = spanOf(broken, [lex('el', 'الـ'), 'ma3adi', lex('bokra', 'بكرة')]);
    const result = francoToArabic(broken, [span], { aliases });
    expect(result.text).toBe('الـ,\nma3adi بكرة');
    expect(result.unrendered.map((token) => token.text)).toEqual(['ma3adi']);

    const english = 'el ma3adi';
    const guarded = spanOf(english, [en('el'), 'ma3adi']);
    expect(francoToArabic(english, [guarded], { aliases }).text).toBe('el ma3adi');
  });

  test('(ii) a spelling two entities share with different names is not used', () => {
    const text = 'kallem 7assan';
    const span = spanOf(text, [lex('kallem', 'كلم'), '7assan']);
    const aliases = [
      { alias: '7assan', arabic: 'حسن' },
      { alias: '7assan', arabic: 'حسان' },
      { alias: '7assan', arabic: 'حسن' },
    ];
    const result = francoToArabic(text, [span], { aliases });
    expect(result.text).toBe('كلم 7assan');
    expect(result.unrendered).toEqual([{ text: '7assan', start: 7, end: 13 }]);
  });

  test('(ii) the same name twice is one alias; blank and over-long aliases are skipped', () => {
    const text = 'kallem 7assan';
    const span = spanOf(text, [lex('kallem', 'كلم'), '7assan']);
    const aliases = [
      { alias: '7assan', arabic: 'حسن' },
      { alias: '7assan', arabic: ' حسن ' },
      { alias: '  ', arabic: 'لا' },
      { alias: 'kallem', arabic: '' },
      { alias: 'a b c d e', arabic: 'طويل' },
    ];
    expect(francoToArabic(text, [span], { aliases }).text).toBe('كلم حسن');
  });

  test('(iii) Franco words with no lexicon form or alias go through the digit map', () => {
    const text = 'ana ma3rafsh ha3mel eh';
    const span = spanOf(text, [lex('ana', 'أنا'), 'ma3rafsh', 'ha3mel', lex('eh', 'إيه')]);
    const result = francoToArabic(text, [span]);
    expect(result.text).toBe('أنا معرفش هعمل إيه');
    expect(result.rendered.map((piece) => piece.rule)).toEqual([
      'lexicon',
      'digits',
      'digits',
      'lexicon',
    ]);
  });

  test('(iv) English and other Latin words stay Latin and are not reported', () => {
    const text = 'lazem a3mel el deploy l Zayed Kitchen';
    const span = spanOf(text, [
      lex('lazem', 'لازم'),
      lex('a3mel', 'أعمل'),
      lex('el', 'الـ'),
      en('deploy'),
      lex('l', 'لـ'),
      latin('Zayed'),
      latin('Kitchen'),
    ]);
    const result = francoToArabic(text, [span]);
    expect(result.text).toBe('لازم أعمل الـ deploy لـ Zayed Kitchen');
    expect(result.unrendered).toEqual([]);
  });

  test('(v) a Franco word no rule renders stays Latin and is listed, with its offsets', () => {
    const text = 'lazem 7aga 3ala el so2al';
    const span = spanOf(text, [
      lex('lazem', 'لازم'),
      '7aga',
      lex('3ala', 'على'),
      lex('el', 'الـ'),
      'so2al',
    ]);
    const result = francoToArabic(text, [span]);
    expect(result.text).toBe('لازم 7aga على الـ so2al');
    expect(result.unrendered).toEqual([
      { text: '7aga', start: 6, end: 10 },
      { text: 'so2al', start: 19, end: 24 },
    ]);
  });

  test('a rendered «الـ», «لـ» or «بـ» joins the rendered word after it', () => {
    const text = 'el beit w bel 3arabeya w lel 7ad';
    const span = spanOf(text, [
      lex('el', 'الـ'),
      lex('beit', 'بيت'),
      lex('w', 'و'),
      lex('bel', 'بـ'),
      lex('3arabeya', 'عربية'),
      lex('w', 'و'),
      lex('lel', 'لـ'),
      lex('7ad', 'حد'),
    ]);
    expect(francoToArabic(text, [span]).text).toBe('البيت و بعربية و لحد');
  });

  test('«لـ» and «الـ…» make «لل…»; «لـ» and «الـ» before a Latin word too', () => {
    const text = 'l elbeit';
    expect(
      francoToArabic(text, [spanOf(text, [lex('l', 'لـ'), lex('elbeit', 'البيت')])]).text,
    ).toBe('للبيت');
    const chain = 'l el meeting';
    const span = spanOf(chain, [lex('l', 'لـ'), lex('el', 'الـ'), en('meeting')]);
    expect(francoToArabic(chain, [span]).text).toBe('للـ meeting');
  });

  test('«الـ» before a word that has its own «ال» adds nothing', () => {
    const text = 'el sob7 bel elbeit';
    const span = spanOf(text, [
      lex('el', 'الـ'),
      lex('sob7', 'الصبح'),
      lex('bel', 'بـ'),
      lex('elbeit', 'البيت'),
    ]);
    expect(francoToArabic(text, [span]).text).toBe('الصبح بالبيت');
  });

  test('a prefix stays apart before a line break, a sign or an unrendered word', () => {
    const text = 'el\nbeit, el. beit el 7aga';
    const span = spanOf(text, [
      lex('el', 'الـ'),
      lex('beit', 'بيت'),
      lex('el', 'الـ'),
      lex('beit', 'بيت'),
      lex('el', 'الـ'),
      '7aga',
    ]);
    expect(francoToArabic(text, [span]).text).toBe('الـ\nبيت, الـ. بيت الـ 7aga');
  });

  test('text outside the spans is not touched: Arabic, numbers, URLs, Franco outside a span', () => {
    const text = 'كلم el client 5pm https://x.io/a3 — bokra el 3ayez';
    const second = text.indexOf('bokra');
    const spans = [
      spanOf(text, [lex('bokra', 'بكرة'), lex('el', 'الـ'), lex('3ayez', 'عايز')], second),
    ];
    expect(francoToArabic(text, spans).text).toBe(
      'كلم el client 5pm https://x.io/a3 — بكرة العايز',
    );
  });

  test('no spans: the text as it is', () => {
    const text = 'ana msh fady\nbokra';
    expect(francoToArabic(text, [])).toEqual({ text, rendered: [], unrendered: [] });
  });

  test('several spans are rendered in place, in any order', () => {
    const text = 'bokra. قابلت حد. 3ayez a3mel';
    const first = spanOf(text, [lex('bokra', 'بكرة')]);
    const second = spanOf(
      text,
      [lex('3ayez', 'عايز'), lex('a3mel', 'أعمل')],
      text.indexOf('3ayez'),
    );
    expect(francoToArabic(text, [second, first]).text).toBe('بكرة. قابلت حد. عايز أعمل');
  });
});

/** A small seeded generator, so the property tests are deterministic. */
function random(seed: number) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 2 ** 32;
  };
  return {
    pick: <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)] as T,
    next,
  };
}

const ALPHABET = [
  'a',
  'e',
  'i',
  'o',
  'u',
  'b',
  'd',
  'k',
  'l',
  'm',
  'n',
  's',
  'h',
  'y',
  'w',
  'c',
  'x',
  '2',
  '3',
  '5',
  '7',
  '9',
  "3'",
  '0',
];
const WORDS = 600;

describe('francoToArabic: properties over generated words', () => {
  const { pick, next } = random(0xda77e1);
  const words = Array.from({ length: WORDS }, () =>
    Array.from({ length: 1 + Math.floor(next() * 7) }, () => pick(ALPHABET)).join(''),
  );

  test('the digit map gives Arabic letters only, or nothing', () => {
    for (const word of words) {
      const arabic = francoDigitsToArabic(word);
      if (arabic !== undefined) expect(arabic).toMatch(ARABIC_ONLY);
    }
  });

  test('the digit map is deterministic and ignores case', () => {
    for (const word of words)
      expect(francoDigitsToArabic(word.toUpperCase())).toBe(francoDigitsToArabic(word));
  });

  test('every Franco word of a span is rendered in Arabic or listed, never both; others stay as written', () => {
    for (let round = 0; round < 200; round += 1) {
      const count = 1 + Math.floor(next() * 6);
      const chosen = Array.from({ length: count }, (): Word => {
        const word = pick(words);
        const roll = next();
        return roll < 0.2 ? en(`x${word}`) : roll < 0.3 ? latin(`c${word}`) : word;
      });
      const text = `قبل ${chosen.map((word) => (typeof word === 'string' ? word : word[0])).join(' ')} بعد`;
      const span = spanOf(text, chosen, 4);
      const result = francoToArabic(text, [span]);

      const franco = span.tokens.filter((token) => token.kind === 'franco');
      const rendered = new Set(result.rendered.map((piece) => piece.start));
      const unrendered = new Set(result.unrendered.map((token) => token.start));
      for (const token of franco)
        expect(rendered.has(token.start) !== unrendered.has(token.start)).toBe(true);
      for (const piece of result.rendered) expect(piece.arabic).toMatch(ARABIC_ONLY);

      // The words that stay Latin are all in the output, in order; the Arabic around the span is untouched.
      const latinWords = span.tokens
        .filter((token) => !rendered.has(token.start))
        .map((token) => token.text);
      const kept = result.text.split(' ').filter((word) => /\p{Script=Latin}|\d/u.test(word));
      expect(kept).toEqual(latinWords);
      expect(result.text.startsWith('قبل ')).toBe(true);
      expect(result.text.endsWith(' بعد')).toBe(true);
    }
  });
});
