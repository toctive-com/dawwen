// SPDX-License-Identifier: AGPL-3.0-only
// F3.3 Behavior 3: the spoken-form preprocessor, driven by the table in `spoken-form.fixtures.ts`.
import { describe, expect, test } from 'vitest';
import type { FrancoRenderSpan, FrancoRenderToken } from '../text/franco-to-arabic.js';
import { prayerTimes } from '../time/prayer.js';
import {
  SPOKEN_FORM_CASES,
  SPOKEN_FORM_CATEGORIES,
  type SpokenFormCase,
} from './spoken-form.fixtures.js';
import { spokenForm } from './spoken-form.js';

/** The detector's span over the Franco words of a row, found in its text in order. */
function spanOf(text: string, words: NonNullable<SpokenFormCase['franco']>): FrancoRenderSpan {
  let cursor = 0;
  const tokens = words.map(([value, kind, arabic]): FrancoRenderToken => {
    const start = text.indexOf(value, cursor);
    if (start < 0) throw new Error(`"${value}" is not in "${text}"`);
    cursor = start + value.length;
    return { text: value, start, end: cursor, kind, ...(arabic ? { arabic } : {}) };
  });
  return { tokens };
}

const run = (row: SpokenFormCase) =>
  spokenForm(row.input, {
    ...row.options,
    ...(row.franco ? { franco: [spanOf(row.input, row.franco)] } : {}),
  });

describe('[F3.3-AC1] spoken-form table', () => {
  test('has at least 150 rows, and rows in every category', () => {
    expect(SPOKEN_FORM_CASES.length).toBeGreaterThanOrEqual(150);
    const used = new Set(SPOKEN_FORM_CASES.map((row) => row.category));
    expect([...SPOKEN_FORM_CATEGORIES].filter((category) => !used.has(category))).toEqual([]);
  });

  test('has no duplicate rows', () => {
    const keys = SPOKEN_FORM_CASES.map((row) => `${row.input}\u0000${JSON.stringify(row.options)}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  for (const category of SPOKEN_FORM_CATEGORIES) {
    describe(category, () => {
      test.each(SPOKEN_FORM_CASES.filter((row) => row.category === category))(
        '$input → $expected',
        (row) => {
          expect(run(row)).toBe(row.expected);
        },
      );
    });
  }
});

describe('spokenForm', () => {
  test('is deterministic and idempotent: its output reads the same a second time', () => {
    for (const row of SPOKEN_FORM_CASES) {
      const once = run(row);
      expect(run(row)).toBe(once);
      if (row.category !== 'address' && !row.franco) {
        expect(spokenForm(once, row.options)).toBe(once);
      }
    }
  });

  test('leaves no digit in an Arabic reply', () => {
    const exempt = new Set(['latin', 'english', 'url', 'address']);
    for (const row of SPOKEN_FORM_CASES) {
      if (
        exempt.has(row.category) ||
        row.input === 'الساعة 24:10 غلط' ||
        row.input === 'الميعاد 45/13'
      ) {
        continue;
      }
      expect(run(row), row.input).not.toMatch(/[\d\u0660-\u0669]/u);
    }
  });

  test('names the part of a 24-hour time from the day’s prayer times when it has them', () => {
    // Cairo, 21 December: Asr is about 14:40, so 14:50 is «العصر»; with the fixed hours (Asr 15:00) it is «الضهر».
    const date = { year: 2026, month: 12, day: 21 };
    const prayers = prayerTimes(date, { latitude: 30.0444, longitude: 31.2357 }, 'egyptian');
    const day = { date, zone: 'Africa/Cairo', prayers };
    expect(spokenForm('الميعاد 14:50', { day })).toBe('الميعاد تلاتة إلا عشرة العصر');
    expect(spokenForm('الميعاد 14:50')).toBe('الميعاد تلاتة إلا عشرة الضهر');
    // Maghrib is about 17:00 in December: 17:10 is «المغرب» by the prayers, «العصر» by the fixed hours.
    expect(spokenForm('الميعاد 17:10', { day })).toBe('الميعاد خمسة وعشرة المغرب');
    expect(spokenForm('الميعاد 17:10')).toBe('الميعاد خمسة وعشرة العصر');
  });

  test('keeps line breaks and the punctuation a voice pauses on', () => {
    expect(spokenForm('أول حاجة 3 تاسكات.\nتاني حاجة الساعة 5؟')).toBe(
      'أول حاجة تلات تاسكات.\nتاني حاجة الساعة خمسة؟',
    );
  });

  test('an empty or emoji-only text is empty', () => {
    expect(spokenForm('')).toBe('');
    expect(spokenForm('👍🎉')).toBe('');
  });
});

describe('linear time on adversarial input (CodeQL ReDoS, alert 17)', () => {
  const spaces = ' '.repeat(50_000);
  test.each([
    ['Arabic, spaces then a word', `عندك${spaces}x`, 'عندك x'],
    ['Arabic, spaces then a closing mark', `عندك${spaces}،`, 'عندك،'],
    ['Arabic, spaces at the end of a line', `عندك${spaces}\nبكرة`, 'عندك\nبكرة'],
    ['English, spaces then a word', `ok${spaces}x`, 'ok x'],
  ])('%s: 50,000 spaces finish well under 100 ms', (_name, input, expected) => {
    const started = Date.now();
    const out = spokenForm(input);
    expect(Date.now() - started).toBeLessThan(100);
    expect(out).toBe(expected);
  });
});
