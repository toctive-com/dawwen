// SPDX-License-Identifier: AGPL-3.0-only
import { createI18n } from '@dawwen/i18n';
import { fireEvent } from '@testing-library/react-native';
import { useDirection } from '@dawwen/ui';
import { Stack } from 'expo-router';
import { useLocale } from 'expo-router/react-navigation';
import { renderRouter, screen } from 'expo-router/testing-library';
import { useState } from 'react';
import { Text } from 'react-native';
import { DirectionRoot } from '../src/direction';
import { useI18n } from '../src/i18n';

jest.mock('../src/i18n', () => ({ useI18n: jest.fn() }));

function Layout() {
  const [locale, setLocale] = useState<'ar' | 'en'>('en');
  jest.mocked(useI18n).mockReturnValue(createI18n({ locale }));
  return (
    <DirectionRoot>
      <Text
        onPress={() => {
          setLocale(locale === 'en' ? 'ar' : 'en');
        }}
      >
        switch
      </Text>
      <Stack />
    </DirectionRoot>
  );
}

/** Headers, the arrow back and the swipe back read `useLocale`, and our components `useDirection`. */
const Screen = () => (
  <>
    <Text testID="navigation">{useLocale().direction}</Text>
    <Text testID="components">{useDirection()}</Text>
  </>
);

test('the layout and the screens of the router change their direction while the app runs', async () => {
  await renderRouter({ _layout: Layout, index: Screen });
  for (const direction of ['ltr', 'rtl', 'ltr']) {
    expect(screen.getByTestId('navigation')).toHaveTextContent(direction);
    expect(screen.getByTestId('components')).toHaveTextContent(direction);
    expect(JSON.stringify(screen.toJSON())).toContain(`"direction":"${direction}"`);
    await fireEvent.press(screen.getByText('switch'));
  }
});
