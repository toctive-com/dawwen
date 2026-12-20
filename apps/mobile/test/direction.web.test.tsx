// SPDX-License-Identifier: AGPL-3.0-only
// The browser's half. The other test runs the half for phones.
import { createI18n } from '@dawwen/i18n';
import { render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { DirectionRoot } from '../src/direction';
import { useI18n } from '../src/i18n';

jest.mock('../src/i18n', () => ({ useI18n: jest.fn() }));
jest.mock('../src/page-direction', () => jest.requireActual<object>('../src/page-direction.ts'));

const app = (locale: 'ar' | 'en') => {
  jest.mocked(useI18n).mockReturnValue(createI18n({ locale }));
  return (
    <DirectionRoot>
      <Text>{locale}</Text>
    </DirectionRoot>
  );
};

test('the page follows the language, for dialogs and screen readers', async () => {
  const documentElement = { dir: 'rtl', lang: 'ar' };
  Object.defineProperty(globalThis, 'document', { value: { documentElement }, configurable: true });
  try {
    const { rerender } = await render(app('en'));
    expect(documentElement).toEqual({ dir: 'ltr', lang: 'en' });
    await rerender(app('ar'));
    expect(documentElement).toEqual({ dir: 'rtl', lang: 'ar' });
    expect(JSON.stringify(screen.toJSON())).toContain('"dir":"rtl"');
  } finally {
    Reflect.deleteProperty(globalThis, 'document');
  }
});
