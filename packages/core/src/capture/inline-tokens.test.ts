// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { type InlinePriority, parseInlineTokens } from './inline-tokens.js';

interface Case {
  text: string;
  tags?: string[];
  people?: string[];
  priority?: InlinePriority | null;
  /** The text without its tokens. Omitted: the text is unchanged. */
  stripped?: string;
}

const RLM = '\u200F';
const LRM = '\u200E';

/** One row per behavior of F1.3 "Inline tokens" and its edge cases. Unlisted fields are empty. */
const CASES: Record<string, Case> = {
  // Tags: Arabic, Latin, Franco.
  'Arabic tag': { text: 'اشتري ورق #مكتب', tags: ['مكتب'], stripped: 'اشتري ورق' },
  'Arabic tag with shadda': { text: 'كلم #مورّدين', tags: ['مورّدين'], stripped: 'كلم' },
  'Arabic tag with tatweel': { text: 'فكرة #مكـــتب', tags: ['مكـــتب'], stripped: 'فكرة' },
  'Latin tag': { text: 'buy paper #office', tags: ['office'], stripped: 'buy paper' },
  'Franco tag': { text: 'kalem el bank #sho8l', tags: ['sho8l'], stripped: 'kalem el bank' },
  "Franco tag with 3'": { text: "#sh3'l bokra", tags: ["sh3'l"], stripped: 'bokra' },
  'tag at the start': { text: '#مكتب اشتري ورق', tags: ['مكتب'], stripped: 'اشتري ورق' },
  'tag in the middle': { text: 'اشتري #مكتب ورق', tags: ['مكتب'], stripped: 'اشتري ورق' },
  'tag with underscore and dash': {
    text: 'plan #q4_launch-v2 now',
    tags: ['q4_launch-v2'],
    stripped: 'plan now',
  },
  'tag with letters and digits': { text: 'خطة #2026خطة', tags: ['2026خطة'], stripped: 'خطة' },
  'tag with Arabic-Indic digits and letters': {
    text: 'خطة #ربع٤',
    tags: ['ربع٤'],
    stripped: 'خطة',
  },
  'trailing dash is not part of the tag': { text: 'x #tag- y', tags: ['tag'], stripped: 'x - y' },
  'two tags': { text: 'a #one #two b', tags: ['one', 'two'], stripped: 'a b' },
  'same tag spelled two ways is one tag': {
    text: '#مورّدين و #موردين',
    tags: ['مورّدين'],
    stripped: 'و',
  },
  'Latin tags differ only in case': { text: '#Office #office', tags: ['Office'], stripped: '' },
  'alef forms fold together': { text: '#أحمد #احمد', tags: ['أحمد'], stripped: '' },
  'full-width hash': { text: 'ورق ＃مكتب', tags: ['مكتب'], stripped: 'ورق' },

  // Arabic punctuation and other ends of a token.
  'Arabic comma ends a tag': { text: 'ورق #مكتب، وأقلام', tags: ['مكتب'], stripped: 'ورق، وأقلام' },
  'Arabic semicolon ends a tag': { text: 'ورق #مكتب؛ بكرة', tags: ['مكتب'], stripped: 'ورق؛ بكرة' },
  'Arabic question mark ends a tag': { text: 'خلصت #مكتب؟', tags: ['مكتب'], stripped: 'خلصت؟' },
  'Arabic comma with no space': { text: 'ورق #مكتب،أقلام', tags: ['مكتب'], stripped: 'ورق،أقلام' },
  'full stop ends a tag': { text: 'Buy paper #office.', tags: ['office'], stripped: 'Buy paper.' },
  'Latin comma ends a tag': {
    text: 'paper #office, pens',
    tags: ['office'],
    stripped: 'paper, pens',
  },
  'colon ends a person': { text: '@حسن: كلمه', people: ['حسن'], stripped: ': كلمه' },
  'exclamation ends a tag': { text: 'يلا #سفر!', tags: ['سفر'], stripped: 'يلا!' },
  'tag in brackets': { text: 'ورق (#مكتب)', tags: ['مكتب'], stripped: 'ورق ()' },
  'tag in guillemets': { text: '«#مكتب»', tags: ['مكتب'], stripped: '«»' },
  'tag after an Arabic comma with no space': {
    text: 'ورق،#مكتب',
    tags: ['مكتب'],
    stripped: 'ورق،',
  },
  'quoted tag': { text: "say '#done' now", tags: ['done'], stripped: "say '' now" },
  'emoji ends a tag': { text: 'رحلة #سفر🎉', tags: ['سفر'], stripped: 'رحلة 🎉' },
  'emoji after a space': { text: '#سفر 🎉', tags: ['سفر'], stripped: '🎉' },
  'emoji-only tag is not a tag': { text: 'يلا #🎉' },
  'a tag on its own line keeps the lines': {
    text: 'سطر أول #مكتب\nسطر تاني',
    tags: ['مكتب'],
    stripped: 'سطر أول\nسطر تاني',
  },

  // Direction marks.
  'RLM before the sign': { text: `ورق ${RLM}#مكتب`, tags: ['مكتب'], stripped: `ورق ${RLM}` },
  'RLM right after the sign': { text: `ورق #${RLM}مكتب`, tags: ['مكتب'], stripped: 'ورق' },
  'RLM ends a tag': { text: `#مكتب${RLM} ورق`, tags: ['مكتب'], stripped: `${RLM} ورق` },
  'LRM around a Latin tag in Arabic text': {
    text: `اشتري ${LRM}#office${LRM} بكرة`,
    tags: ['office'],
    stripped: `اشتري ${LRM}${LRM} بكرة`,
  },
  'ALM after a word joins nothing': {
    text: 'كلم\u061C@حسن',
    people: ['حسن'],
    stripped: 'كلم\u061C',
  },
  'direction isolate around a person': {
    text: 'مع \u2068@Hassan\u2069 بكرة',
    people: ['Hassan'],
    stripped: 'مع \u2068\u2069 بكرة',
  },

  // People.
  'Arabic person': { text: 'كلم @حسن بكرة', people: ['حسن'], stripped: 'كلم بكرة' },
  'Latin person': { text: 'call @Hassan tomorrow', people: ['Hassan'], stripped: 'call tomorrow' },
  'Franco person': {
    text: 'ana lazem a3mel follow up m3 @7assan',
    people: ['7assan'],
    stripped: 'ana lazem a3mel follow up m3',
  },
  'Franco person with 3': { text: '@3ammar bokra', people: ['3ammar'], stripped: 'bokra' },
  'two people, one spelled twice': {
    text: '@حسن و @سارة و @حسن',
    people: ['حسن', 'سارة'],
    stripped: 'و و',
  },
  'full-width at': { text: 'كلم ＠حسن', people: ['حسن'], stripped: 'كلم' },
  'person then Arabic comma': {
    text: 'كلم @حسن، وبعدين',
    people: ['حسن'],
    stripped: 'كلم، وبعدين',
  },
  'person with a sentence stop and no space': {
    text: 'كلم @حسن.بكرة',
    people: ['حسن'],
    stripped: 'كلم.بكرة',
  },

  // Priority.
  'priority 1': { text: 'ادفع الفاتورة !1', priority: 1, stripped: 'ادفع الفاتورة' },
  'priority 4': { text: '!4 someday', priority: 4, stripped: 'someday' },
  'priority in Arabic-Indic digits': { text: 'ادفع !٢', priority: 2, stripped: 'ادفع' },
  'priority in Persian digits': { text: 'ادفع !۳', priority: 3, stripped: 'ادفع' },
  'full-width exclamation': { text: 'ادفع ！1', priority: 1, stripped: 'ادفع' },
  'priority then Arabic comma': { text: 'ادفع !1، بسرعة', priority: 1, stripped: 'ادفع، بسرعة' },
  'the last priority wins': { text: '!3 ادفع !1', priority: 1, stripped: 'ادفع' },
  'priority 5 is not a priority': { text: 'ادفع !5' },
  'priority 0 is not a priority': { text: 'ادفع !0' },
  'two digits are not a priority': { text: 'ادفع !12' },
  'a letter after the digit is not a priority': { text: 'ادفع !1st' },
  'exclamation after a word is not a priority': { text: 'wow!1 ok' },
  'double exclamation is not a priority': { text: 'يلا !!1' },

  // Numbers and phone numbers.
  'invoice number is not a tag': { text: 'فاتورة #1500' },
  'Arabic-Indic invoice number is not a tag': { text: 'فاتورة #١٥٠٠' },
  'number with dashes is not a tag': { text: 'طلب #12-34' },
  'phone number after # is not a tag': { text: 'اتصل #01001234567' },
  'phone number after @ is not a person': { text: 'رقمه @01001234567' },
  'international phone number': {
    text: 'كلم +201001234567 !1',
    priority: 1,
    stripped: 'كلم +201001234567',
  },
  'clock time is not a person': { text: 'قابلني @5pm' },
  'clock time with minutes is not a person': { text: 'meeting @10:30' },
  'Arabic clock time is not a person': { text: 'قابلني @٩م' },
  'Franco-looking time with a vowel is still a time': { text: 'gym @8am' },

  // E-mail addresses and links.
  'e-mail address': { text: 'ابعت لـ hassan@example.com' },
  'e-mail address with a dot and plus': { text: 'mail a.b+x@mail.example.org now' },
  'e-mail address after a bracket': {
    text: 'mail (sara@example.com) !2',
    priority: 2,
    stripped: 'mail (sara@example.com)',
  },
  'domain after @ is not a person': { text: 'شوف @example.com' },
  'link with a fragment': { text: 'شوف https://example.com/page#section' },
  'link with an at path': { text: 'تابع https://social.example/@hassan' },
  'www link with a hash': { text: 'www.example.com/#/home' },
  'link then a real tag': {
    text: 'https://example.com/#top #مكتب',
    tags: ['مكتب'],
    stripped: 'https://example.com/#top',
  },
  'C# is not a tag': { text: 'learn C# today' },
  'hash inside a word is not a tag': { text: 'abc#def' },
  'double hash is not a tag': { text: '##مكتب' },
  'bare signs': { text: '# @ ! وخلاص' },

  // Everything together.
  'the story of F1.3': {
    text: 'ana lazem a3mel follow up m3 @7assan 3ala el invoice #مورّدين !1',
    tags: ['مورّدين'],
    people: ['7assan'],
    priority: 1,
    stripped: 'ana lazem a3mel follow up m3 3ala el invoice',
  },
  'AC1 text': {
    text: 'اشتري ورق طباعة #مكتب !2',
    tags: ['مكتب'],
    priority: 2,
    stripped: 'اشتري ورق طباعة',
  },
  'a tag, a person and an invoice number': {
    text: 'فاتورة #1500 من @المورد #مشتريات',
    tags: ['مشتريات'],
    people: ['المورد'],
    stripped: 'فاتورة #1500 من',
  },
  'empty text': { text: '' },
  'only tokens': {
    text: '#مكتب @حسن !2',
    tags: ['مكتب'],
    people: ['حسن'],
    priority: 2,
    stripped: '',
  },
};

describe('parseInlineTokens', () => {
  test('has at least 60 table cases (F1.3 Tests)', () => {
    expect(Object.keys(CASES).length).toBeGreaterThanOrEqual(60);
  });

  test.each(Object.entries(CASES))('%s', (_, row) => {
    const parsed = parseInlineTokens(row.text);
    expect({
      tags: parsed.tags,
      people: parsed.people,
      priority: parsed.priority,
      text: parsed.text,
    }).toEqual({
      tags: row.tags ?? [],
      people: row.people ?? [],
      priority: row.priority ?? null,
      text: row.stripped ?? row.text.trim(),
    });
  });

  test('gives each token its span, its raw text and its normalized form', () => {
    const text = 'كلم @7assan عن #مورّدين !٢';
    const { tokens } = parseInlineTokens(text);
    expect(tokens).toEqual([
      {
        kind: 'person',
        handle: '7assan',
        norm: '7assan',
        script: 'franco',
        start: 4,
        end: 11,
        raw: '@7assan',
      },
      { kind: 'tag', name: 'مورّدين', norm: 'موردين', start: 15, end: 23, raw: '#مورّدين' },
      { kind: 'priority', priority: 2, start: 24, end: 26, raw: '!٢' },
    ]);
    for (const token of tokens) expect(text.slice(token.start, token.end)).toBe(token.raw);
  });

  test('a token span includes a direction mark typed after the sign', () => {
    const [token] = parseInlineTokens(`#${RLM}مكتب`).tokens;
    expect(token).toMatchObject({ start: 0, end: 6, raw: `#${RLM}مكتب`, name: 'مكتب' });
  });

  test('a person handle reports its script', () => {
    const scripts = parseInlineTokens('@حسن @Hassan @7assan').tokens.map((token) =>
      token.kind === 'person' ? token.script : null,
    );
    expect(scripts).toEqual(['arab', 'latn', 'franco']);
  });

  test('raw_text is kept: the input is not changed', () => {
    const text = 'ورق #مكتب !2';
    parseInlineTokens(text);
    expect(text).toBe('ورق #مكتب !2');
  });
});

describe('parseInlineTokens properties', () => {
  /** A small seeded generator, so a failure reproduces. */
  function random(seed: number) {
    let state = seed >>> 0;
    return () => {
      state = (state * 1664525 + 1013904223) >>> 0;
      return state / 2 ** 32;
    };
  }
  const PIECES = [
    '#',
    '@',
    '!',
    '＃',
    '1',
    '4',
    '٢',
    '5',
    'حسن',
    'مكتب',
    'office',
    '7assan',
    '3ala',
    ' ',
    ' ',
    '\n',
    '،',
    '؛',
    '؟',
    '.',
    ',',
    ':',
    '(',
    ')',
    '«',
    '»',
    "'",
    '-',
    '_',
    RLM,
    LRM,
    '\u2068',
    '\u2069',
    '🎉',
    'a@b.com',
    'https://x.io/#a',
    '+20',
    '١٥٠٠',
    'ـ',
    'ّ',
  ];
  const samples = (() => {
    const next = random(20261229);
    return Array.from({ length: 500 }, () =>
      Array.from(
        { length: 1 + Math.floor(next() * 14) },
        () => PIECES[Math.floor(next() * PIECES.length)],
      ).join(''),
    );
  })();

  test('tokens are in order, do not overlap and match their spans', () => {
    for (const text of samples) {
      let previous = 0;
      for (const token of parseInlineTokens(text).tokens) {
        expect(token.start, text).toBeGreaterThanOrEqual(previous);
        expect(token.end, text).toBeGreaterThan(token.start);
        expect(text.slice(token.start, token.end), text).toBe(token.raw);
        previous = token.end;
      }
    }
  });

  test('tags and people have a letter; priorities are 1–4; lists have no duplicate', () => {
    for (const text of samples) {
      const parsed = parseInlineTokens(text);
      for (const token of parsed.tokens) {
        if (token.kind === 'tag') expect(token.name, text).toMatch(/\p{L}/u);
        if (token.kind === 'person') expect(token.handle, text).toMatch(/\p{L}/u);
        if (token.kind === 'priority') expect([1, 2, 3, 4], text).toContain(token.priority);
      }
      expect(new Set(parsed.tags).size, text).toBe(parsed.tags.length);
      expect(new Set(parsed.people).size, text).toBe(parsed.people.length);
    }
  });

  test('the stripped text has no tokens left, and stripping again changes nothing', () => {
    for (const text of samples) {
      const once = parseInlineTokens(text).text;
      const again = parseInlineTokens(once);
      expect(again.tokens, JSON.stringify(text)).toEqual([]);
      expect(again.text, JSON.stringify(text)).toBe(once.trim());
    }
  });

  test('a text without signs is unchanged apart from its outer spaces', () => {
    for (const text of samples) {
      const plain = text.replace(/[#@!＃＠！]/gu, '');
      expect(parseInlineTokens(plain)).toEqual({
        tokens: [],
        tags: [],
        people: [],
        priority: null,
        text: plain.trim(),
      });
    }
  });
});

describe('long input', () => {
  // CodeQL: unbounded runs before "@" or "://", and a trailing-quote trim, were quadratic.
  test.each([
    ['letters', 'a'.repeat(50_000)],
    ['percent signs', '%'.repeat(50_000)],
    ['a tag of quotes', `#a${"'".repeat(50_000)}b`],
    ['a tag ending in quotes', `#a${"'".repeat(50_000)}`],
    ['letters and a sign', `${'a'.repeat(50_000)} @x`],
  ])('%s parse in linear time', (_name, text) => {
    // Quadratic work over 50,000 characters takes seconds; linear takes about a millisecond. The fastest of three runs,
    // so a busy machine pausing one run does not fail it.
    const runs = Array.from({ length: 3 }, () => {
      const started = Date.now();
      parseInlineTokens(text);
      return Date.now() - started;
    });
    expect(Math.min(...runs)).toBeLessThan(250);
  });

  test('an e-mail with a long local part still hides its sign', () => {
    expect(parseInlineTokens(`${'a'.repeat(100)}@example.com`).people).toEqual([]);
  });
});
