// SPDX-License-Identifier: AGPL-3.0-only
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import {
  addLevel,
  browserHaptic,
  CAPTURE_STATUS_LOOK,
  CAPTURE_STATUSES,
  CaptureStatusBadge,
  formatElapsed,
  HOLD_MS,
  levelOfDecibels,
  pressKindOf,
  RecordButton,
  type RecordButtonProps,
  RecordingTimer,
  Waveform,
} from '../src/capture.js';
import { COLORS } from '../src/index.js';
import { show } from './show.js';

let clock = 0;
beforeEach(() => {
  clock = 1000;
  vi.spyOn(Date, 'now').mockImplementation(() => clock);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const LABEL = 'سجّل ملاحظة صوتية';

function button(props: Partial<RecordButtonProps> = {}) {
  const handlers = {
    onPressIn: vi.fn(),
    onRelease: vi.fn(),
    onToggle: vi.fn(),
    onHaptic: vi.fn(),
  };
  const all = { state: 'idle', label: LABEL, ...handlers, ...props } satisfies RecordButtonProps;
  const shown = show(<RecordButton {...all} />);
  return { ...shown, ...all, all, element: screen.getByRole('button', { name: LABEL }) };
}

/** A finger on the button for `ms`, as react-native-web hears it. */
function press(element: HTMLElement, ms: number) {
  fireEvent.mouseDown(element, { button: 0, buttons: 1 });
  clock += ms;
  fireEvent.mouseUp(element, { button: 0 });
  fireEvent.click(element);
}

test('a press shorter than 250 ms is a tap, a longer one a hold', () => {
  expect(HOLD_MS).toBe(250);
  expect(pressKindOf(0)).toBe('tap');
  expect(pressKindOf(249)).toBe('tap');
  expect(pressKindOf(250)).toBe('hold');
});

test('the press shows and is felt as the finger lands, before the screen starts to record', () => {
  const order: string[] = [];
  const { element, onPressIn, onHaptic } = button({
    onPressIn: vi.fn(() => order.push('record')),
    onHaptic: vi.fn(() => order.push('haptic')),
  });
  const before = getComputedStyle(element).transform;
  fireEvent.mouseDown(element, { button: 0, buttons: 1 });
  // Synchronous: nothing (no timer, no animation) between the finger and the feedback.
  expect(onHaptic).toHaveBeenCalledWith('press');
  expect(onPressIn).toHaveBeenCalledTimes(1);
  expect(order).toEqual(['haptic', 'record']);
  expect(getComputedStyle(element).transform).not.toBe(before);
  expect(getComputedStyle(element).transform).toContain('scale(0.9)');
});

test('a tap and a hold are reported once each, with how long the finger stayed', () => {
  const { element, onRelease, onToggle } = button();
  press(element, 120);
  expect(onRelease).toHaveBeenLastCalledWith({ kind: 'tap', heldMs: 120 });
  press(element, 1500);
  expect(onRelease).toHaveBeenLastCalledWith({ kind: 'hold', heldMs: 1500 });
  expect(onRelease).toHaveBeenCalledTimes(2);
  // The clicks after the fingers are the same presses, not a toggle.
  expect(onToggle).not.toHaveBeenCalled();
});

test('a screen reader double tap, which has no finger, toggles the recording', () => {
  const { element, onToggle, onPressIn, onRelease, update, all } = button();
  expect(element.getAttribute('aria-pressed')).toBe('false');
  clock += 5000;
  fireEvent.click(element);
  expect(onToggle).toHaveBeenCalledTimes(1);
  expect(onPressIn).not.toHaveBeenCalled();
  expect(onRelease).not.toHaveBeenCalled();
  update(<RecordButton {...all} state="recording" />);
  expect(screen.getByRole('button', { name: LABEL }).getAttribute('aria-pressed')).toBe('true');
});

test('each state looks different also without its colour', () => {
  const { element, update, all } = button();
  const drawingOf = () => element.querySelector('svg')?.innerHTML;
  const idle = { fill: getComputedStyle(element).backgroundColor, drawing: drawingOf() };
  expect(idle.fill).toBe('rgb(15, 107, 98)'); // the accent
  update(<RecordButton {...all} state="holding" />);
  expect(getComputedStyle(element).transform).toContain('scale(1.15)');
  expect(getComputedStyle(element).backgroundColor).toBe('rgb(180, 35, 24)'); // danger
  expect(COLORS.light.danger).toBe('#b42318');
  update(<RecordButton {...all} state="recording" />);
  const recording = drawingOf();
  expect(recording).not.toBe(idle.drawing);
  expect(element.querySelectorAll('svg')).toHaveLength(1);
  update(<RecordButton {...all} state="locked" />);
  expect(element.querySelectorAll('svg')).toHaveLength(2);
});

test('locking is felt once', () => {
  const onHaptic = vi.fn();
  const { update, all } = button({ state: 'holding', onHaptic });
  update(<RecordButton {...all} state="locked" />);
  update(<RecordButton {...all} state="locked" />);
  expect(onHaptic.mock.calls).toEqual([['lock']]);
});

test('a disabled button reports nothing', () => {
  const { element, onPressIn, onToggle } = button({ isDisabled: true });
  press(element, 100);
  clock += 5000;
  fireEvent.click(element);
  expect(onPressIn).not.toHaveBeenCalled();
  expect(onToggle).not.toHaveBeenCalled();
  expect(element.getAttribute('aria-disabled')).toBe('true');
});

test('in a browser the default haptic is a short vibration where there is one', () => {
  const vibrate = vi.fn(() => true);
  vi.stubGlobal('navigator', { ...navigator, vibrate });
  browserHaptic('press');
  browserHaptic('lock');
  expect(vibrate.mock.calls).toEqual([[10], [20]]);
  vi.unstubAllGlobals();
  vi.stubGlobal('navigator', { ...navigator, vibrate: undefined });
  expect(() => {
    browserHaptic('press');
  }).not.toThrow();
  vi.unstubAllGlobals();
});

test.each([
  [-Infinity, 0],
  [Number.NaN, 0],
  [-90, 0],
  [-60, 0],
  [-30, 0.5],
  [0, 1],
  [6, 1],
])('a meter of %s dBFS is a level of %s', (decibels, level) => {
  expect(levelOfDecibels(decibels)).toBe(level);
});

test('the levels keep the newest ones', () => {
  expect(addLevel([0.1, 0.2], 0.3, 2)).toEqual([0.2, 0.3]);
  expect(addLevel([], 0.5)).toEqual([0.5]);
});

test('the waveform draws the newest levels at the right, in Arabic too, and screen readers hear only its label', () => {
  const { container } = show(
    <Waveform label="مستوى الصوت" levels={[0.9, 0.1, 0.5, 1]} bars={3} height={40} />,
  );
  const wave = screen.getByRole('img', { name: 'مستوى الصوت' });
  expect(getComputedStyle(wave).direction).toBe('ltr');
  const bars = [...wave.children] as HTMLElement[];
  expect(bars.map((bar) => getComputedStyle(bar).height)).toEqual(['4px', '20px', '40px']);
  expect(bars.every((bar) => bar.getAttribute('aria-hidden') === 'true')).toBe(true);
  expect(container.textContent).toBe('');
});

test('a waveform that starts is padded with silence, and a paused one is quieter', () => {
  const { update } = show(<Waveform label="level" levels={[0.5]} bars={4} />);
  const heights = () =>
    [...screen.getByRole('img').children].map((bar) => getComputedStyle(bar).height);
  expect(heights()).toEqual(['3px', '3px', '3px', '20px']);
  const colorOf = () => getComputedStyle(screen.getByRole('img').lastElementChild!).backgroundColor;
  const live = colorOf();
  update(<Waveform label="level" levels={[0.5]} bars={4} isPaused />);
  expect(colorOf()).not.toBe(live);
});

test.each([
  [0, 'latn', '0:00'],
  [999, 'latn', '0:00'],
  [65_000, 'latn', '1:05'],
  [25 * 60_000, 'latn', '25:00'],
  [3_725_000, 'latn', '1:02:05'],
  [65_000, 'arab', '١:٠٥'],
  [-5, 'latn', '0:00'],
  [Number.NaN, 'latn', '0:00'],
] as const)('%s ms is %s as "%s"', (ms, numerals, text) => {
  expect(formatElapsed(ms, numerals)).toBe(text);
});

test('the timer says its label with the time, keeps its digits from left to right and does not speak by itself', () => {
  show(<RecordingTimer label="مدة التسجيل" elapsedMs={65_000} numerals="arab" />);
  const timer = screen.getByRole('timer', { name: 'مدة التسجيل ١:٠٥' });
  expect(timer.getAttribute('aria-live')).toBe('off');
  expect(getComputedStyle(screen.getByText('١:٠٥')).direction).toBe('ltr');
  expect(timer.querySelector('svg')).toBeNull();
});

test('from 25 minutes the timer warns, with an icon and the colour of warning', () => {
  const { update } = show(<RecordingTimer label="Recording time" elapsedMs={25 * 60_000 - 1} />);
  const normal = getComputedStyle(screen.getByText('24:59')).color;
  update(<RecordingTimer label="Recording time" elapsedMs={25 * 60_000} />);
  expect(screen.getByRole('timer').querySelector('svg')).not.toBeNull();
  expect(getComputedStyle(screen.getByText('25:00')).color).not.toBe(normal);
  update(<RecordingTimer label="Recording time" elapsedMs={1000} warningFromMs={500} />);
  expect(screen.getByRole('timer').querySelector('svg')).not.toBeNull();
});

test.each(CAPTURE_STATUSES)('the state %s says its words and has its own icon', (status) => {
  show(<CaptureStatusBadge status={status} label={`state ${status}`} />);
  const badge = screen.getByLabelText(`state ${status}`);
  expect(badge.querySelector('svg')).not.toBeNull();
  expect(screen.getByText(`state ${status}`)).toBeDefined();
});

test('no two states share an icon', () => {
  const icons = CAPTURE_STATUSES.map((status) => CAPTURE_STATUS_LOOK[status].icon);
  expect(new Set(icons).size).toBe(icons.length);
});

test('the words of a state keep the colour of text; only its icon is coloured', () => {
  show(<CaptureStatusBadge status="failed" label="معرفناش نفهمه — جرّب تاني" />);
  const badge = screen.getByLabelText('معرفناش نفهمه — جرّب تاني');
  expect(getComputedStyle(screen.getByText('معرفناش نفهمه — جرّب تاني')).color).not.toBe(
    getComputedStyle(badge.querySelector('svg')!).color,
  );
});

test('the parts can change while shown without remounting', () => {
  const { update } = show(<RecordingTimer label="t" elapsedMs={0} />);
  act(() => {
    update(<RecordingTimer label="t" elapsedMs={1000} isPaused />);
  });
  expect(screen.getByText('0:01')).toBeDefined();
});
