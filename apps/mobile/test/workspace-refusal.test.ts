// SPDX-License-Identifier: AGPL-3.0-only
import { CommandError } from '@dawwen/core';
import { createI18n } from '@dawwen/i18n';
import { refusalText } from '../src/workspaces/refusal';

const i18n = createI18n({ locale: 'en' });

test('a refused command, an order that could not be made, and anything else each say why', () => {
  expect(refusalText(i18n, new CommandError('E_NOT_FOUND'))).toBe('This item no longer exists.');
  expect(refusalText(i18n, new RangeError('The sort key became too long'))).toBe(
    'The order could not be changed. Please try again.',
  );
  expect(refusalText(i18n, new Error('boom'))).toBe('Something unexpected went wrong.');
});
