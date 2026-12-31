// SPDX-License-Identifier: AGPL-3.0-only
// The contact and payment detectors on the canonical and the original form (03-ai §7.3 rules 6 and 7). The shared
// exact fixture file `obfuscation.jsonl` is replayed in packages/pipeline (injection.fixtures.test.ts).
import { describe, expect, test } from 'vitest';
import { findUnsafeSpans, removeSpans, trustedDetails, untrustedSpans } from './unsafe.js';

describe('findUnsafeSpans', () => {
  test.each([
    ['https://example.com/pay', 'url', 'example.com/pay'],
    ['www.example.org', 'url', 'example.org'],
    ['example.com.eg', 'url', 'example.com.eg'],
    ['ahmed@example.com', 'email', 'ahmed@example.com'],
    ['01012345678', 'phone', '01012345678'],
    ['+201012345678', 'phone', '01012345678'],
    ['+447911123456', 'phone', '447911123456'],
    ['29801011234567', 'national_id', '29801011234567'],
    ['EG380019000500000000263180002', 'iban', 'EG380019000500000000263180002'],
    ['4111111111111111', 'card', '4111111111111111'],
    ['1234567', 'digits', '1234567'],
  ])('%s is %s', (text, kind, value) => {
    expect(findUnsafeSpans(`قبل ${text} بعد`)).toEqual([
      { kind, value, start: 4, end: 4 + text.length },
    ]);
  });

  test('ordinary text holds none', () => {
    for (const text of [
      'اجتماع 12/5/2026 الساعة 10:30',
      'اشتري ٥ كيلو لحمة بـ 2500 جنيه',
      'e.g. call him at home. Me too',
      'منيو رمضان، الفرع التاني',
      'dawwen.app',
    ]) {
      expect(findUnsafeSpans(text), text).toEqual([]);
    }
  });
});

describe('QA of #238', () => {
  test.each([
    ['t.me/scam', 't.me/scam'],
    ['x.com/evil', 'x.com/evil'],
    ['t.co/abc', 't.co/abc'],
    ['evil([.])com', 'evil.com'],
    ['evil[[.]]com', 'evil.com'],
    ['evil{[.]}com', 'evil.com'],
    ['hxxps[:]//evil([.])com/pay', 'evil.com/pay'],
  ])('%s is a URL with key %s, and removing it leaves nothing', (text, value) => {
    const spans = findUnsafeSpans(`ادخل ${text} دلوقتي`);
    expect(spans.map(({ kind, value: key }) => [kind, key])).toEqual([['url', value]]);
    expect(removeSpans(`ادخل ${text} دلوقتي`, spans)).toBe('ادخل دلوقتي');
  });

  test('"e.g." is still no URL', () => {
    expect(findUnsafeSpans('e.g. this, E.G. that')).toEqual([]);
  });

  test.each([
    '010–1234–5678',
    '010‐1234‐5678',
    '010,1234,5678',
    [...'01012345678'].map((d) => `${d}\u0301`).join(''),
    [...'01012345678'].join('😀'),
  ])('%s is the phone 01012345678', (text) => {
    expect(findUnsafeSpans(`كلم ${text}`).map(({ kind, value }) => [kind, value])).toEqual([
      ['phone', '01012345678'],
    ]);
  });

  test('"23/45/6789" is no date and its 8 digits are found; a real date with spaces stays', () => {
    expect(findUnsafeSpans('pay to 23/45/6789').map(({ value }) => value)).toEqual(['23456789']);
    expect(findUnsafeSpans('meeting on 12 / 5 / 2026')).toEqual([]);
  });

  test('space-grouped thousands are a 7-digit run (owner question on #238)', () => {
    const text = 'invoice 1 500 000 EGP';
    expect(removeSpans(text, findUnsafeSpans(text))).toBe('invoice EGP');
  });

  test.each([
    ['"a." × 50k', 'a.'.repeat(50_000)],
    ['"a-" × 50k + "!"', `${'a-'.repeat(50_000)}!`],
    ['"a" + 100k spaces + "."', `a${' '.repeat(100_000)}.`],
    ['"a at " × 25k', 'a at '.repeat(25_000)],
    ['"a.co " × 25k', 'a.co '.repeat(25_000)],
    ['"x@" × 50k', 'x@'.repeat(50_000)],
    // CodeQL js/polynomial-redos on #238: the URL key trimmed trailing punctuation with `[…]+$`.
    ['100k "!"', '!'.repeat(100_000)],
    ['a URL then 100k "!" and a letter', `https://example.com/${'!'.repeat(100_000)}x`],
    ['a URL then 100k "!"', `https://example.com/${'!'.repeat(100_000)}`],
  ])('%s is scanned in under 1.5 s', (_name, text) => {
    const started = Date.now();
    findUnsafeSpans(text);
    expect(Date.now() - started).toBeLessThan(1500);
  });
});

test('removeSpans tidies a 100k run of spaces and punctuation in linear time', () => {
  const text = `010 1234 5678${' '.repeat(50_000)}${'-'.repeat(50_000)}x${' '.repeat(50_000)}`;
  const started = Date.now();
  expect(removeSpans(text, findUnsafeSpans(text))).toBe('x');
  expect(Date.now() - started).toBeLessThan(1500);
});

test('a URL key drops the punctuation that ends the sentence', () => {
  expect(findUnsafeSpans('شوف https://example.com/pay!!!').map(({ value }) => value)).toEqual([
    'example.com/pay',
  ]);
});

describe('trusted details', () => {
  test('a number the owner saved for a person is not untrusted, in any spelling', () => {
    const trusted = trustedDetails(['حسن السباك +20 10 1234 5678', 'owner@example.com']);
    expect(untrustedSpans('كلم حسن على ٠١٠١٢٣٤٥٦٧٨', trusted)).toEqual([]);
    expect(untrustedSpans('ابعت لـ OWNER@example.com', trusted)).toEqual([]);
    expect(untrustedSpans('كلم ٠١١١٢٣٤٥٦٧٨', trusted).map(({ value }) => value)).toEqual([
      '01112345678',
    ]);
  });
});

describe('removeSpans', () => {
  test('the rest of the text stays, tidied', () => {
    const text = 'حوّل على ٠١٠١٢٣٤٥٦٧٨ ، وابعت الإيصال';
    expect(removeSpans(text, findUnsafeSpans(text))).toBe('حوّل على، وابعت الإيصال');
  });
});
