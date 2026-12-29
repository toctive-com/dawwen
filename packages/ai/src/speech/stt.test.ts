// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { type LangSpan, langSpansOf } from './stt.js';

/** The text of each span, with its language. */
const runs = (text: string) =>
  langSpansOf(text).map(({ start, end, lang }) => [lang, text.slice(start, end)]);

describe('langSpansOf: language runs computed from scripts (03-ai §3.1)', () => {
  test('English words in Latin script are en, the rest ar; spaces and punctuation join the run before', () => {
    expect(runs('عندي meeting مع الـ supplier بكرة الساعة 11.')).toEqual([
      ['ar', 'عندي '],
      ['en', 'meeting '],
      ['ar', 'مع الـ '],
      ['en', 'supplier '],
      ['ar', 'بكرة الساعة 11.'],
    ]);
  });

  test('Arabized English such as «ميتنج» stays ar', () => {
    expect(runs('عندي ميتنج مع الكلاينت')).toEqual([['ar', 'عندي ميتنج مع الكلاينت']]);
  });

  test('an English-only sentence is one en span', () => {
    expect(runs('I need the report by Sunday')).toEqual([['en', 'I need the report by Sunday']]);
  });

  test('what comes before the first letter joins the first run', () => {
    expect(runs('3 meetings بكرة')).toEqual([
      ['en', '3 meetings '],
      ['ar', 'بكرة'],
    ]);
  });

  test('the spans cover the whole text without gaps', () => {
    const text = '«تمام» OK, هبعت الـ invoice للـ client 2:30!';
    const spans = langSpansOf(text);
    expect(spans[0]?.start).toBe(0);
    expect(spans.at(-1)?.end).toBe(text.length);
    spans.slice(1).forEach((span, index) => {
      expect(span.start).toBe((spans[index] as LangSpan).end);
      expect(span.lang).not.toBe(spans[index]?.lang);
    });
  });

  test('tashkeel and Eastern digits are Arabic script; characters outside the BMP keep UTF-16 offsets', () => {
    expect(runs('غدًا ٣ مرات')).toEqual([['ar', 'غدًا ٣ مرات']]);
    const text = 'تمام 👍 ok';
    expect(langSpansOf(text)).toEqual([
      { start: 0, end: 8, lang: 'ar' },
      { start: 8, end: text.length, lang: 'en' },
    ]);
  });

  test('empty text has no spans; text without letters is ar', () => {
    expect(langSpansOf('')).toEqual([]);
    expect(langSpansOf('11:30')).toEqual([{ start: 0, end: 5, lang: 'ar' }]);
  });
});
