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
