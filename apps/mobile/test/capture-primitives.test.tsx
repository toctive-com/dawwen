// SPDX-License-Identifier: AGPL-3.0-only
// The record button as on a phone (T0.2-09). packages/ui/test/capture.test.tsx has the tests for the browser.
import { DirectionProvider } from '@dawwen/ui';
import { RecordButton, type RecordButtonProps, RecordingTimer } from '@dawwen/ui/capture';
import { fireEvent, render, screen, userEvent } from '@testing-library/react-native';
import { AppThemeProvider } from '../src/theme';

const LABEL = 'سجّل ملاحظة صوتية';

async function showButton(props: Partial<RecordButtonProps> = {}) {
  const all = {
    state: 'idle',
    label: LABEL,
    onPressIn: jest.fn(),
    onRelease: jest.fn(),
    onToggle: jest.fn(),
    onHaptic: jest.fn(),
    ...props,
  } satisfies RecordButtonProps;
  await render(
    <AppThemeProvider>
      <DirectionProvider direction="rtl">
        <RecordButton {...all} />
      </DirectionProvider>
    </AppThemeProvider>,
  );
  return all;
}

test('on a phone, a finger is felt and reported at once, and its release once', async () => {
  const { onPressIn, onRelease, onToggle, onHaptic } = await showButton();
  const button = screen.getByRole('togglebutton', { name: LABEL });
  expect(button.props.accessibilityState).toMatchObject({ checked: false });
  await userEvent.press(button);
  expect(onHaptic).toHaveBeenCalledWith('press');
  expect(onPressIn).toHaveBeenCalledTimes(1);
  expect(onRelease).toHaveBeenCalledTimes(1);
  expect(onRelease).toHaveBeenCalledWith(expect.objectContaining({ kind: 'tap' }));
  // The press that follows the finger is the same press, not a toggle.
  expect(onToggle).not.toHaveBeenCalled();
});

test('on a phone, a screen reader activation toggles, with toggle semantics', async () => {
  const { onToggle, onPressIn } = await showButton({ state: 'recording' });
  const button = screen.getByRole('togglebutton', { name: LABEL });
  expect(button.props.accessibilityState).toMatchObject({ checked: true });
  // VoiceOver and TalkBack activate with a press that has no finger.
  await fireEvent.press(button);
  expect(onToggle).toHaveBeenCalledTimes(1);
  expect(onPressIn).not.toHaveBeenCalled();
});

test('on a phone, the timer keeps its digits from left to right in Arabic', async () => {
  await render(
    <AppThemeProvider>
      <DirectionProvider direction="rtl">
        <RecordingTimer label="مدة التسجيل" elapsedMs={65_000} />
      </DirectionProvider>
    </AppThemeProvider>,
  );
  expect(screen.getByText('1:05')).toHaveStyle({ writingDirection: 'ltr' });
});
