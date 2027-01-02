// SPDX-License-Identifier: AGPL-3.0-only
// The contact and payment detectors on the canonical and the original form (03-ai §7.3 rules 6 and 7). The shared
// exact fixture file `obfuscation.jsonl` is replayed in packages/pipeline (injection.fixtures.test.ts).
import { describe, expect, test } from 'vitest';
import { findUnsafeSpans, removeSpans, trustedDetails, untrustedSpans } from './unsafe.js';

/** The fastest of three runs, in ms: the best run is the least disturbed by other work on the machine. */
function fastestMs(work: () => void): number {
  let best = Number.POSITIVE_INFINITY;
  for (let run = 0; run < 3; run++) {
    const started = Date.now();
    work();
    best = Math.min(best, Date.now() - started);
  }
  return best;
}

/**
 * ReDoS guard that does not depend on the machine's speed: the work on 100k characters takes less than 3× the work
 * on 50k (linear is 2×, quadratic 4×). A run that is fast anyway (under 100 ms at 100k) passes, because timer noise
 * dominates there; a quadratic scan of 100k characters takes seconds. A hard ceiling stays for a catastrophic case.
 */
function expectLinear(work: (n: number) => void, n = 100_000): void {
  const half = fastestMs(() => {
    work(n / 2);
  });
  const full = fastestMs(() => {
    work(n);
  });
  expect(full).toBeLessThan(10_000);
  if (full >= 100) expect(full / Math.max(half, 1)).toBeLessThan(3);
}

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
    ['"a." × n', (n: number) => 'a.'.repeat(n / 2)],
    ['"a-" × n + "!"', (n: number) => `${'a-'.repeat(n / 2)}!`],
    ['"a" + n spaces + "."', (n: number) => `a${' '.repeat(n)}.`],
    ['"a at " × n', (n: number) => 'a at '.repeat(n / 4)],
    ['"a.co " × n', (n: number) => 'a.co '.repeat(n / 4)],
    ['"x@" × n', (n: number) => 'x@'.repeat(n / 2)],
    // CodeQL js/polynomial-redos on #238: the URL key trimmed trailing punctuation with `[…]+$`.
    ['n "!"', (n: number) => '!'.repeat(n)],
    ['a URL then n "!" and a letter', (n: number) => `https://example.com/${'!'.repeat(n)}x`],
    ['a URL then n "!"', (n: number) => `https://example.com/${'!'.repeat(n)}`],
  ])('%s is scanned in linear time', (_name, make) => {
    expectLinear((n) => findUnsafeSpans(make(n)));
  });
});

test('removeSpans tidies a long run of spaces and punctuation in linear time', () => {
  const text = `010 1234 5678${' '.repeat(50_000)}${'-'.repeat(50_000)}x${' '.repeat(50_000)}`;
  expect(removeSpans(text, findUnsafeSpans(text))).toBe('x');
  expectLinear((n) => {
    const long = `010 1234 5678${' '.repeat(n)}${'-'.repeat(n)}x${' '.repeat(n)}`;
    removeSpans(long, findUnsafeSpans(long));
  });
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
