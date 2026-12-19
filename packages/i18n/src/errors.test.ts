// SPDX-License-Identifier: AGPL-3.0-only
import type { ErrorCode } from '@dawwen/core';
import { expect, expectTypeOf, test } from 'vitest';
import { createI18n, errorText, type MessageKey } from './index.js';

test('every code has a message, and every message has a code', () => {
  type CodeOf<Key> = Key extends `errors.${infer Name}` ? `E_${Uppercase<Name>}` : never;
  // Compared by `pnpm typecheck`, because this package may use only the types of core.
  expectTypeOf<CodeOf<MessageKey>>().toEqualTypeOf<ErrorCode | 'E_UNKNOWN'>();
});

test('shows the message in the language of the reader', () => {
  const ar = createI18n({ locale: 'ar' });
  expect(errorText(ar, 'E_NOT_FOUND')).toBe('هذا العنصر لم يعد موجودًا.');
  expect(errorText(createI18n({ locale: 'en' }), 'E_NOT_FOUND')).toBe(
    'This item no longer exists.',
  );
  for (const code of ['E_FROM_THE_FUTURE', '', 'constructor']) {
    expect(errorText(ar, code)).toBe('حدث خطأ غير متوقع.');
  }
});
