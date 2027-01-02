// SPDX-License-Identifier: AGPL-3.0-only
// The components as on a phone. packages/ui/test has the tests for the browser.
import { Button, ChoiceCards, DirectionProvider, ProgressRing, Text, TextField } from '@dawwen/ui';
import { fireEvent, render } from '@testing-library/react-native';
import { AppThemeProvider } from '../src/theme';
import { AccessibilityInfo, Dimensions, type HostInstance, View } from 'react-native';
import { renderRouter, screen } from 'expo-router/testing-library';
import { useState } from 'react';

const open = () => renderRouter('./app', { initialUrl: '/dev/components' });

afterEach(() => {
  Object.assign(globalThis, { __DEV__: true });
});

test('a developer can look at the components in both directions', async () => {
  await open();
  expect(screen.getByRole('heading', { name: 'المكونات' })).toHaveStyle({ textAlign: 'start' });
  expect(screen.getByRole('heading', { name: 'Components' })).toHaveStyle({ textAlign: 'start' });
});

test('[F0.2-AC2] on a phone, an English title in the Arabic interface starts on the left', async () => {
  await render(
    <AppThemeProvider>
      <DirectionProvider direction="rtl">
        <Text isContent>Call the supplier</Text>
        <Text isContent>كلّم المورد</Text>
      </DirectionProvider>
    </AppThemeProvider>,
  );
  // A phone turns left and right around in a Text from right to left, so this must not say "left" (docs/spikes/RTL.md).
  expect(screen.getByText('Call the supplier')).toHaveStyle({
    writingDirection: 'ltr',
    textAlign: 'end',
  });
  expect(screen.getByText('كلّم المورد')).toHaveStyle({
    writingDirection: 'rtl',
    textAlign: 'start',
  });
});

test('choice cards: one of them is chosen, screen readers hear each by its label, a press chooses another', async () => {
  const changes: string[] = [];
  function Cards() {
    const [value, setValue] = useState<'a' | 'b'>('a');
    return (
      <ChoiceCards
        label="الاسم"
        value={value}
        onChange={(next) => {
          changes.push(next);
          setValue(next);
        }}
        testID="cards"
        cards={[
          { value: 'a', label: 'الاسم: حسن', children: <Text isContent>حسن</Text> },
          { value: 'b', label: 'الاسم: حسن المخزن', children: <Text isContent>حسن المخزن</Text> },
        ]}
      />
    );
  }
  await render(
    <AppThemeProvider>
      <DirectionProvider direction="rtl">
        <Cards />
      </DirectionProvider>
    </AppThemeProvider>,
  );
  expect(screen.getByTestId('cards')).toHaveProp('role', 'radiogroup');
  expect(screen.getByTestId('cards')).toHaveProp('aria-label', 'الاسم');
  expect(screen.getByRole('radio', { name: 'الاسم: حسن' })).toBeChecked();
  expect(screen.getByRole('radio', { name: 'الاسم: حسن المخزن' })).not.toBeChecked();
  await fireEvent.press(screen.getByRole('radio', { name: 'الاسم: حسن المخزن' }));
  expect(screen.getByRole('radio', { name: 'الاسم: حسن المخزن' })).toBeChecked();
  // The chosen one again changes nothing.
  await fireEvent.press(screen.getByRole('radio', { name: 'الاسم: حسن المخزن' }));
  expect(changes).toEqual(['b']);
});

test('on a phone, a busy button tells the screen reader and ignores more presses', async () => {
  await open();
  const [save] = screen.getAllByRole('button', { name: 'احفظ' });
  await fireEvent.press(save!);
  expect(screen.getAllByRole('button', { name: 'احفظ' })[0]).toBeBusy();

  const onPress = jest.fn();
  const inApp = (isBusy: boolean) => (
    <AppThemeProvider>
      <DirectionProvider direction="rtl">
        <Button label="احفظ" isBusy={isBusy} onPress={onPress} />
      </DirectionProvider>
    </AppThemeProvider>
  );
  const button = await render(inApp(true));
  await fireEvent.press(button.getByRole('button'));
  expect(onPress).not.toHaveBeenCalled();
  await button.rerender(inApp(false));
  await fireEvent.press(button.getByRole('button'));
  expect(onPress).toHaveBeenCalledTimes(1);
});

test('an iPhone says a new mistake aloud', async () => {
  const say = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockClear();
  const field = (error?: string) => (
    <AppThemeProvider>
      <DirectionProvider direction="ltr">
        <TextField label="Email" value="" error={error} onChangeText={jest.fn()} />
      </DirectionProvider>
    </AppThemeProvider>
  );
  const { rerender } = await render(field());
  expect(say).not.toHaveBeenCalled();
  await rerender(field('The email is empty'));
  expect(say).toHaveBeenCalledWith('The email is empty');
});

test('on a phone, a field reads its mistake aloud until it is fixed', async () => {
  await open();
  const email = screen.getByLabelText('Email');
  expect(email).toHaveProp('accessibilityHint', 'The email has no @');
  expect(screen.getByText('The email has no @')).toBeOnTheScreen();
  await fireEvent.changeText(email, 'ahmed@example.com');
  expect(screen.getByLabelText('Email')).not.toHaveProp('accessibilityHint');
  expect(screen.queryByText('The email has no @')).toBeNull();
});

test('a released app does not have the page', async () => {
  Object.assign(globalThis, { __DEV__: false });
  await open();
  expect(screen).toHavePathname('/today');
});

test('a screen reader on a phone offers the actions of a swipe', async () => {
  await open();
  const [row] = screen.getAllByRole('button', { name: /Call the supplier tomorrow.*Late/ });
  await fireEvent(row!, 'accessibilityAction', { nativeEvent: { actionName: 'Done' } });
  expect(screen.getByTestId('toast')).toHaveTextContent('Done');
});

test('on a phone, a menu runs its action, and a choice can be made', async () => {
  // Jest has no layout, so nothing answers this question.
  const native = View.prototype as Pick<HostInstance, 'measureInWindow'>;
  const measure = jest.spyOn(native, 'measureInWindow').mockImplementation((answer) => {
    answer(300, 500, 48, 48);
  });
  await open();
  await fireEvent.press(screen.getAllByRole('button', { name: 'تفاصيل أكتر' }).at(-1)!);
  const remove = await screen.findByRole('menuitem', { name: 'احذف التسجيل' });
  await fireEvent.press(remove);
  measure.mockRestore();
  expect(await screen.findByText('تحذف التسجيل؟')).toBeOnTheScreen();

  await fireEvent.press(screen.getByRole('radio', { name: 'الأسبوع' }));
  expect(screen.getByRole('radio', { name: 'الأسبوع' })).toBeChecked();
  await fireEvent.press(screen.getByRole('tab', { name: 'السجل' }));
  expect(screen.getByRole('tab', { name: 'السجل' })).toBeSelected();
});

test('on a phone, the date picker chooses a day and screen readers change the time', async () => {
  await open();
  const day = screen.getByRole('button', { name: /^الخميس، 24 ديسمبر 2026، 15 رجب 1448 هـ$/ });
  expect(day).not.toBeSelected();
  await fireEvent.press(day);
  expect(
    screen.getByRole('button', { name: /^الخميس، 24 ديسمبر 2026، 15 رجب 1448 هـ$/ }),
  ).toBeSelected();
  expect(screen.getByText('الخميس، 24 ديسمبر 2026')).toBeOnTheScreen();
  expect(
    screen.getByRole('button', { name: /^الجمعة، 25 ديسمبر 2026، .*، يوم أجازة$/ }),
  ).toBeOnTheScreen();

  const [hour] = screen.getAllByRole('spinbutton', { name: 'الساعة' });
  expect(hour).toHaveAccessibilityValue({ now: 3, text: '3:30 م' });
  await fireEvent(hour!, 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
  expect(screen.getAllByRole('spinbutton', { name: 'الساعة' })[0]).toHaveAccessibilityValue({
    now: 4,
    text: '4:30 م',
  });
});

test('with large letters, the ring around a number grows', async () => {
  const { width, height, scale } = Dimensions.get('window');
  Dimensions.set({ window: { width, height, scale, fontScale: 2 } });
  const ring = await render(
    <AppThemeProvider>
      <DirectionProvider direction="rtl">
        <ProgressRing value={0.5} label="خلصت">
          <Text>5</Text>
        </ProgressRing>
      </DirectionProvider>
    </AppThemeProvider>,
  );
  expect(ring.getByRole('progressbar')).toHaveStyle({ width: 96, height: 96 });
});
