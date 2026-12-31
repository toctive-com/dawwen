// SPDX-License-Identifier: AGPL-3.0-only
// What the user chose in Settings → Accessibility & feedback (T0.9-14) on top of the device: the text size and the motion
// reach every component through the theme.
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { AccessibilityInfo } from 'react-native';
import { afterEach, expect, test, vi } from 'vitest';
import {
  DirectionProvider,
  Text,
  TEXT,
  textStyle,
  type ThemeOptions,
  ThemeProvider,
  useReducedMotion,
  useTheme,
} from '../src/index.js';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function Probe() {
  const { textScale } = useTheme();
  return (
    <span data-testid="probe">{JSON.stringify({ textScale, reduced: useReducedMotion() })}</span>
  );
}

const showWith = (options: ThemeOptions) =>
  render(
    <ThemeProvider choice="light" isSystemDark={false} hasMoreContrast={false} {...options}>
      <DirectionProvider direction="rtl">
        <Probe />
        <Text testID="text">نص</Text>
      </DirectionProvider>
    </ThemeProvider>,
  );

const probe = () => JSON.parse(screen.getByTestId('probe').textContent ?? '') as unknown;

test('[T0.9-14] without a choice, text has the size of the design and motion follows the device', () => {
  showWith({});
  expect(probe()).toEqual({ textScale: 1, reduced: false });
  expect(getComputedStyle(screen.getByTestId('text')).fontSize).toBe(`${TEXT.body.size.arabic}px`);
});

test('[T0.9-14] a larger text size reaches every text, and a choice about motion wins over the device', () => {
  showWith({ textScale: 1.5, isMotionReduced: true });
  expect(probe()).toEqual({ textScale: 1.5, reduced: true });
  const size = Math.round(TEXT.body.size.arabic * 1.5);
  expect(getComputedStyle(screen.getByTestId('text')).fontSize).toBe(`${size}px`);
});

test('[T0.9-14] motion turned on in the app stays on when the device reduces it', async () => {
  vi.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  showWith({});
  await waitFor(() => expect(probe()).toEqual({ textScale: 1, reduced: true }));
  cleanup();
  showWith({ isMotionReduced: false });
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(probe()).toEqual({ textScale: 1, reduced: false });
});

test('[T0.9-14] a text size keeps whole pixels and a line tall enough for Arabic marks', () => {
  const style = textStyle('caption', 'arabic', true, 1.15);
  expect(style.fontSize).toBe(Math.round(TEXT.caption.size.arabic * 1.15));
  expect(style.lineHeight).toBeGreaterThanOrEqual(Math.round(style.fontSize * 1.65));
  expect(textStyle('caption', 'arabic', true)).toEqual(textStyle('caption', 'arabic', true, 1));
});

test('motion outside a theme follows the device', () => {
  // Without a ThemeProvider `useTheme` throws; `useReducedMotion` does not.
  const Reduced = () => <span data-testid="reduced">{String(useReducedMotion())}</span>;
  render(<Reduced />);
  expect(screen.getByTestId('reduced').textContent).toBe('false');
});
