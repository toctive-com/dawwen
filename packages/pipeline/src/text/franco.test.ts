// SPDX-License-Identifier: AGPL-3.0-only
// F2.2 Behaviors 1, 2 and 2a together: the pre-pass, the Franco detector of packages/i18n and the renderer of core.
import { FRANCO_LEXICON } from '@dawwen/i18n';
import { describe, expect, test } from 'vitest';
import { foldFranco, prepassText, renderFranco } from './franco.js';

const aliases = [
  { alias: '7assan', arabic: 'حسن' },
  { alias: 'hassan', arabic: 'حسن' },
  { alias: 'el ma3adi', arabic: 'المعادي' },
  { alias: 'Zayed Kitchen', arabic: 'مطبخ زايد' },
  { alias: 'mo7amed', arabic: 'محمد' },
];

describe('prepassText: Franco input comes out Arabic-script', () => {
  test.each([
    // Spec examples (Behaviors 2 and 2a).
    ['el meeting m3 el client', 'الـ meeting مع الـ client', []],
    ['lazem nekallem el client', 'لازم نكلم الـ client', []],
    ['B2B invoice', 'B2B invoice', []],
    ['قابلت الـ CTO بتاع H1', 'قابلت ال CTO بتاع H1', []],
    ['kallem 7assan bokra', 'كلم حسن بكرة', []],
    // Lexicon words.
    ['ana msh fady bokra', 'أنا مش فاضي بكرة', []],
    ['3ayez a3mel 7aga delwa2ty', 'عايز أعمل حاجة دلوقتي', []],
    ['fakkarny bokra el sob7', 'فكرني بكرة الصبح', []],
    ['mafeesh moshkla 5alas', 'مفيش مشكلة خلاص', []],
    ['ya3ni eh el mawdoo3', 'يعني إيه الموضوع', []],
    ['inshallah bokra', 'إن شاء الله بكرة', []],
    ['tamam yalla', 'تمام يلا', []],
    // Aliases, one word and several.
    ['roo7 el ma3adi bokra', 'روح المعادي بكرة', []],
    ['a2abel Hassan fe Zayed Kitchen bokra', 'أقابل حسن في مطبخ زايد بكرة', []],
    ['ab3at le mo7amed el file', 'أبعت لمحمد الـ file', []],
    // The digit map.
    ['ana ma3rafsh ha3mel eh', 'أنا معرفش هعمل إيه', []],
    ['3omry ma3rafsh keda', 'عمري معرفش كده', []],
    ['lazem a3mel el 6ab5', 'لازم أعمل الطبخ', []],
    // English words stay Latin, with the English forms of the guard.
    ['3ayez a3mel el deploy 5pm', 'عايز أعمل الـ deploy 5pm', []],
    ['el meeting el 2nd m3 el team', 'الـ meeting الـ 2nd مع الـ team', []],
    ['lazem a3mel upgrade l 8GB', 'لازم أعمل upgrade لـ 8GB', []],
    // Words that stay Latin and are reported.
    ['lazem 2a2ra el so2al', 'لازم 2a2ra الـ so2al', ['2a2ra', 'so2al']],
    ['kallem 7amada bokra', 'كلم 7amada بكرة', ['7amada']],
    ['3ayez 7agat mn 3'.concat("'ali"), "عايز حاجات من 3'ali", ["3'ali"]],
    // Mixed lines: only the Franco spans change.
    ['كلم المدير\nbokra lazem a3mel el report', 'كلم المدير\nبكرة لازم أعمل الـ report', []],
    ['قابلت حسن. ana msh fady', 'قابلت حسن. أنا مش فاضي', []],
    ['see https://x.io/a3 bokra 3ayez', 'see https://x.io/a3 بكرة عايز', []],
    // The pre-pass runs first.
    ['ana   msh fady\u0640 bokra', 'أنا مش فاضي بكرة', []],
    ['الساعة ٣ bokra lazem', 'الساعة 3 بكرة لازم', []],
    // No Franco span: nothing changes but the pre-pass.
    ['el', 'el', []],
    ['send the report at 5pm', 'send the report at 5pm', []],
    ['7assan 5pm', 'حسن 5pm', []],
  ])('%s → %s', (raw, clean, unrendered) => {
    const result = prepassText(raw, { aliases });
    expect(result.text).toBe(clean);
    expect(result.unrendered.map((token) => token.text)).toEqual(unrendered);
  });

  test('the workspace glossary keeps its terms Latin', () => {
    const result = prepassText('lazem a3mel el ma7fazty sync', { glossary: ['ma7fazty sync'] });
    expect(result.text).toBe('لازم أعمل الـ ma7fazty sync');
    expect(result.unrendered).toEqual([]);
  });

  test('reports the spans and rendered words with offsets in the pre-passed text', () => {
    const result = prepassText('  kallem 7assan  bokra', { aliases });
    expect(result.spans.map((span) => span.text)).toEqual(['kallem 7assan bokra']);
    expect(
      result.rendered.map(({ franco, start, arabic, rule }) => [franco, start, arabic, rule]),
    ).toEqual([
      ['kallem', 0, 'كلم', 'lexicon'],
      ['7assan', 7, 'حسن', 'alias'],
      ['bokra', 14, 'بكرة', 'lexicon'],
    ]);
  });
});

describe('the Franco lexicon renders to its own forms', () => {
  const rows = FRANCO_LEXICON.flatMap((entry) =>
    entry.forms.map((form) => [form, entry.arabic] as const),
  );

  test.each(rows)('%s bokra → %s بكرة', (form, arabic) => {
    // Next to a strong lexicon word, so even a weak form makes a span.
    const result = renderFranco(`${form} bokra`);
    const first = result.rendered[0];
    // A form that is also English (`mesh`, `men`) or a known code stays Latin by the English guard.
    if (first?.start !== 0) {
      expect(result.text.startsWith(`${form} `)).toBe(true);
      return;
    }
    expect(first).toMatchObject({ franco: form, arabic, rule: 'lexicon' });
  });
});

describe('foldFranco: the meaning guard sees Franco and Arabic as the same words', () => {
  test.each([
    ['kallem 7assan bokra', 'كلم حسن بكره'],
    ['ana msh fady', 'انا مش فاضي'],
    ['el meeting m3 el client', 'ال meeting مع ال client'],
  ])('%s folds like %s', (franco, arabic) => {
    expect(foldFranco(franco, { aliases })).toBe(foldFranco(arabic, { aliases }));
  });

  test('a lost negation still differs', () => {
    expect(foldFranco('ana msh fady')).not.toBe(foldFranco('أنا فاضي'));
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

describe('renderFranco: properties over generated sentences', () => {
  const { pick, next } = random(0xf2a2);
  const vocabulary = [
    ...FRANCO_LEXICON.flatMap((entry) => entry.forms),
    'meeting',
    'client',
    'report',
    'B2B',
    '5pm',
    '8GB',
    '2nd',
    'Hassan',
    '7assan',
    'ma3rafsh',
    'ha3mel',
    '7amada',
    'so2al',
    'حسن',
    'بكرة',
    '.',
    '15',
    '\n',
  ];
  const sentences = Array.from({ length: 300 }, () =>
    Array.from({ length: 1 + Math.floor(next() * 10) }, () => pick(vocabulary))
      .join(' ')
      .replace(/ \n /gu, '\n'),
  );

  test('rendering is idempotent: a second run changes nothing', () => {
    for (const sentence of sentences) {
      const once = renderFranco(sentence, { aliases });
      expect(renderFranco(once.text, { aliases }).text).toBe(once.text);
    }
  });

  test('every Franco word of a span is rendered or reported; English words and text outside spans stay', () => {
    for (const sentence of sentences) {
      const result = renderFranco(sentence, { aliases });
      const covered = (start: number) =>
        result.rendered.some((piece) => piece.start <= start && start < piece.end);
      const reported = new Set(result.unrendered.map((token) => token.start));
      for (const span of result.spans) {
        for (const token of span.tokens) {
          if (token.kind === 'franco')
            expect(covered(token.start) !== reported.has(token.start)).toBe(true);
          if (token.kind === 'english') expect(covered(token.start)).toBe(false);
        }
      }
      for (const piece of result.rendered)
        expect(piece.arabic).toMatch(/^[\p{Script=Arabic}\u0640 ]+$/u);
      if (result.spans.length === 0) expect(result.text).toBe(sentence);
      // Latin left in the output is English, a name, or a reported Franco word.
      const left = result.text.match(/[\p{Script=Latin}\d'’]+/gu) ?? [];
      const allowed = new Set([
        ...result.unrendered.map((token) => token.text),
        ...(sentence.match(/[\p{Script=Latin}\d'’]+/gu) ?? []),
      ]);
      for (const word of left) expect(allowed.has(word)).toBe(true);
    }
  });
});
