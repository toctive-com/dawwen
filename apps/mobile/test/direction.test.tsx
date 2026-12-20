// SPDX-License-Identifier: AGPL-3.0-only
import { createI18n } from '@dawwen/i18n';
import { render, screen } from '@testing-library/react-native';
import { useLocale } from 'expo-router/react-navigation';
import { Text } from 'react-native';
import { DirectionRoot } from '../src/direction';
import { useI18n } from '../src/i18n';
import { applyToPage, directionProps } from '../src/page-direction.ts';

jest.mock('../src/i18n', () => ({ useI18n: jest.fn() }));

/** Headers, the arrow back and the swipe back read this one. */
function Navigation() {
  return <Text testID="navigation">{useLocale().direction}</Text>;
}

const app = (locale: 'ar' | 'en') => {
  jest.mocked(useI18n).mockReturnValue(createI18n({ locale }));
  return (
    <DirectionRoot>
      <Navigation />
    </DirectionRoot>
  );
};

test('layout and navigation change their direction while the app runs', async () => {
  const { rerender } = await render(app('en'));
  for (const [locale, direction] of [
    ['ar', 'rtl'],
    ['en', 'ltr'],
  ] as const) {
    await rerender(app(locale));
    expect(screen.getByTestId('navigation')).toHaveTextContent(direction);
    expect(JSON.stringify(screen.toJSON())).toContain(`"direction":"${direction}"`);
  }
});

test('in a browser the page follows, for dialogs and screen readers', () => {
  const documentElement = { dir: 'rtl', lang: 'ar' };
  Object.defineProperty(globalThis, 'document', { value: { documentElement }, configurable: true });
  try {
    applyToPage(createI18n({ locale: 'en' }));
    expect(documentElement).toEqual({ dir: 'ltr', lang: 'en' });
  } finally {
    Reflect.deleteProperty(globalThis, 'document');
  }
  expect(directionProps('rtl')).toEqual({ dir: 'rtl' });
});
