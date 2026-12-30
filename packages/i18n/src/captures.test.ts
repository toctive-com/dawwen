// SPDX-License-Identifier: AGPL-3.0-only
// This package may use only the types of core (02 §1 rule 2). The set of codes is compared with core's by
// `pnpm typecheck`; `pnpm i18n` refuses a key that is missing in one language; the tests here read every text.
import type { CaptureFailureCode, CaptureProcessingState } from '@dawwen/core';
import { describe, expect, expectTypeOf, test } from 'vitest';
import { catalogs } from './catalogs.gen.js';
import {
  captureActionLabel,
  captureFailureText,
  createI18n,
  type MessageKey,
  processingStateLabel,
  slowSheetText,
  transcriptLabels,
} from './index.js';

const LOCALES = ['ar', 'en'] as const;
const TITLE = 'captures.failure_title.';
const BODY = 'captures.failure_body.';

type CodeOf<Key, Prefix extends string> = Key extends `${Prefix}${infer Name}`
  ? `E_${Uppercase<Name>}`
  : never;

/** The codes that have a title, read back from the catalogs. */
const CODES = Object.keys(catalogs.en)
  .filter((key) => key.startsWith(TITLE) && !key.endsWith('.unknown'))
  .map((key) => `E_${key.slice(TITLE.length).toUpperCase()}`);

const STATES = [
  'pending',
  'normalizing',
  'transcribing',
  'cleaning',
  'extracting',
  'routing',
  'filed',
  'needs_review',
  'failed',
] as const;

describe('every failure code of core has its texts in both languages', () => {
  test('a code of core without a title and a body, or a text without a code, does not compile', () => {
    expectTypeOf<CodeOf<MessageKey, typeof TITLE>>().toEqualTypeOf<
      CaptureFailureCode | 'E_UNKNOWN'
    >();
    expectTypeOf<CodeOf<MessageKey, typeof BODY>>().toEqualTypeOf<
      CaptureFailureCode | 'E_UNKNOWN'
    >();
  });

  test("the specs' codes are there", () => {
    for (const code of ['E_EMPTY_AUDIO', 'E_STT_FAILED', 'E_NO_ZDR_PROVIDER', 'E_MEDIA_REJECTED']) {
      expect(CODES).toContain(code);
    }
  });

  test.each(CODES)('%s', (code) => {
    const name = code.slice(2).toLowerCase();
    for (const locale of LOCALES) {
      const catalog: Record<string, string> = catalogs[locale];
      expect(catalog[`${TITLE}${name}`], locale).toBeTruthy();
      expect(catalog[`${BODY}${name}`], locale).toBeTruthy();
      for (const gender of [undefined, 'm', 'f'] as const) {
        const text = captureFailureText(createI18n({ locale, gender }), code);
        // Not the general text of an unknown code.
        expect(text.title).not.toBe(catalog[`${TITLE}unknown`]);
        expect(text.body).not.toBe('');
      }
    }
  });
});

test('every processing state has a label in both languages', () => {
  expectTypeOf<(typeof STATES)[number]>().toEqualTypeOf<CaptureProcessingState>();
  for (const locale of LOCALES) {
    const labels = STATES.map((state) => processingStateLabel(createI18n({ locale }), state));
    expect(new Set(labels).size).toBe(STATES.length);
  }
  expect(processingStateLabel(createI18n({ locale: 'ar' }), 'transcribing')).toBe('بيتحوّل لنص…');
  expect(processingStateLabel(createI18n({ locale: 'ar' }), 'extracting')).toBe('بيتفهم…');
});

test('[F2.1-AC3] an empty recording says so, and offers a new recording', () => {
  const text = captureFailureText(createI18n({ locale: 'ar' }), 'E_EMPTY_AUDIO');
  expect(text.title).toBe('التسجيل فاضي — مفيش كلام اتسمع');
  expect(captureActionLabel(createI18n({ locale: 'ar' }), 'record_again')).toBe('تسجيل جديد');
});

test('[F2.1-AC8] no ZDR provider: the spec wording, and Retry', () => {
  const text = captureFailureText(createI18n({ locale: 'ar' }), 'E_NO_ZDR_PROVIDER');
  expect(text.title).toBe('مفيش مزوّد آمن يحوّل الصوت ده لنص دلوقتي');
  expect(captureActionLabel(createI18n({ locale: 'ar' }), 'retry')).toBe('إعادة المحاولة');
});

test('a text that addresses the reader follows the chosen form', () => {
  const body = (gender?: 'm' | 'f') =>
    captureFailureText(createI18n({ locale: 'ar', gender }), 'E_EMPTY_AUDIO').body;
  expect(body('m')).toContain('سجّل تاني');
  expect(body('f')).toContain('سجّلي تاني');
  expect(body()).toBe('لو كان فيه كلام، ممكن تسجيل جديد والموبايل أقرب.');
});

test('a missing or unknown code gets the general text', () => {
  const en = createI18n({ locale: 'en' });
  for (const code of [
    null,
    undefined,
    '',
    'E_FROM_THE_FUTURE',
    'E_CHUNK_FAILED',
    'UNKNOWN',
    'E_',
  ]) {
    expect(captureFailureText(en, code)).toEqual({
      title: "Couldn't understand the recording",
      body: 'The audio is kept. You can listen to it or retry.',
    });
  }
  expect(captureActionLabel(createI18n({ locale: 'ar' }), 'discard')).toBe('حذف التسجيل');
});

test('the slow sheet shows the attempt from the second one, and the offline reason', () => {
  const ar = createI18n({ locale: 'ar', numerals: 'arab' });
  expect(slowSheetText(ar, { attempt: 1, online: true }).attempt).toBeUndefined();
  expect(slowSheetText(ar, { attempt: 3, online: true }).attempt).toBe('المحاولة رقم ٣');
  expect(slowSheetText(ar, { attempt: 1, online: false }).body).toContain('مش متصل');
});

test('[F2.1-AC9] the transcript view texts, with the retention note in both languages', () => {
  const ar = transcriptLabels(createI18n({ locale: 'ar' }), { retentionDays: 30 });
  expect(ar.showRaw).toBe('النص الأصلي');
  expect(ar.noTiming).toBe('مفيش توقيت دقيق للتسجيل ده');
  expect(ar.audioDeleted).toBe('الصوت اتمسح بعد 30 يوم — النص لسه موجود');
  expect(transcriptLabels(createI18n({ locale: 'ar' }), { retentionDays: 7 }).audioDeleted).toBe(
    'الصوت اتمسح بعد 7 أيام — النص لسه موجود',
  );
  const en = transcriptLabels(createI18n({ locale: 'en' }), { retentionDays: 1 });
  expect(en.audioDeleted).toBe('The audio was deleted after 1 day — the text is still here');
  for (const labels of [ar, en]) {
    for (const value of Object.values(labels)) expect(value).not.toBe('');
  }
});
