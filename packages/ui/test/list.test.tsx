// SPDX-License-Identifier: AGPL-3.0-only
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { type ReactNode, type Ref, useImperativeHandle } from 'react';
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { Button, Chip, HorizontalList, ListItem, type SwipeAction } from '../src/index.js';
import { show } from './show.js';

interface FakeProps {
  ref: Ref<{ close: () => void }>;
  renderLeftActions?: () => ReactNode;
  renderRightActions?: () => ReactNode;
  onSwipeableOpenStartDrag: () => void;
  onSwipeableClose: () => void;
  onSwipeableWillOpen: (to: 'left' | 'right') => void;
  children: ReactNode;
}
const close = vi.fn();

// jsdom has no layout and no gestures. This has two buttons for the movement of the row.
vi.mock('react-native-gesture-handler/ReanimatedSwipeable', () => ({
  SwipeDirection: { LEFT: 'left', RIGHT: 'right' },
  default: function Fake(props: FakeProps) {
    useImperativeHandle(props.ref, () => ({ close }));
    const { renderLeftActions: left, renderRightActions: right } = props;
    return (
      <div>
        <div data-testid="left">{left?.()}</div>
        <div data-testid="right">{right?.()}</div>
        {left && <button onClick={() => props.onSwipeableWillOpen('right')}>to the right</button>}
        {right && <button onClick={() => props.onSwipeableWillOpen('left')}>to the left</button>}
        <button onClick={props.onSwipeableOpenStartDrag}>move</button>
        <button onClick={props.onSwipeableClose}>back</button>
        {props.children}
      </div>
    );
  },
}));

const onDone = vi.fn();
const onLater = vi.fn();
const done: SwipeAction = { label: 'خلصت', icon: 'check', tone: 'success', onAction: onDone };
const later: SwipeAction = { label: 'بعدين', icon: 'undo-2', tone: 'accent', onAction: onLater };

// ListItem loads it late. The first time takes longer than a test waits.
beforeAll(() => import('../src/components/swipe.js'));
beforeEach(() => {
  vi.clearAllMocks();
});
afterEach(cleanup);

test.each([
  ['ltr', 'left', 'to the right', 'right', 'to the left'],
  ['rtl', 'right', 'to the left', 'left', 'to the right'],
] as const)(
  'a swipe from the start means the same in both languages (%s)',
  async (direction, startSide, fromStart, endSide, fromEnd) => {
    show(<ListItem title="a" startAction={done} endAction={later} />, direction);
    expect((await screen.findByTestId(startSide)).textContent).toBe('خلصت');
    expect(screen.getByTestId(endSide).textContent).toBe('بعدين');
    fireEvent.click(screen.getByText(fromStart));
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(onLater).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText(fromEnd));
    expect(onLater).toHaveBeenCalledTimes(1);
  },
);

test('a row moves only to the sides that have an action', async () => {
  show(<ListItem title="a" startAction={done} />);
  expect(await screen.findByText('to the left')).toBeDefined();
  expect(screen.queryByText('to the right')).toBeNull();
  cleanup();
  show(<ListItem title="a" />);
  expect(screen.queryByTestId('left')).toBeNull();
});

test('[F0.2-AC2] an English title in an Arabic list starts on the left, and the row stays from right to left', () => {
  show(
    <ListItem
      testID="row"
      title="Call the supplier about invoice 1500"
      subtitle="النهارده"
      startAction={done}
    />,
  );
  expect(getComputedStyle(screen.getByText(/^Call/))).toMatchObject({
    direction: 'ltr',
    textAlign: 'left',
  });
  expect(getComputedStyle(screen.getByText('النهارده')).textAlign).toBe('right');
  expect(screen.getByTestId('row').closest('[dir]')?.getAttribute('dir')).toBe('rtl');
});

test('the end of a swipe with a mouse is not a press, but the next press is one', async () => {
  const onPress = vi.fn();
  show(<ListItem title="مهمة" onPress={onPress} startAction={done} />);
  fireEvent.click(await screen.findByText('move'));
  const row = screen.getByRole('button', { name: 'مهمة' });
  fireEvent.click(row);
  expect(onPress).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('back'));
  fireEvent.click(row);
  expect(onPress).toHaveBeenCalledTimes(1);
});

test('a button in a row does not press the row', () => {
  const onRow = vi.fn();
  const onButton = vi.fn();
  show(
    <ListItem title="مهمة" onPress={onRow} trailing={<Button label="x" onPress={onButton} />} />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'x' }));
  expect(onButton).toHaveBeenCalledTimes(1);
  expect(onRow).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'مهمة' }));
  expect(onRow).toHaveBeenCalledTimes(1);
});

test('a row that folds the rows below it says whether they are shown', () => {
  const onToggle = vi.fn();
  const { update } = show(<ListItem title="الفروع" onPress={onToggle} isExpanded />);
  const row = screen.getByRole('button', { name: 'الفروع' });
  expect(row.getAttribute('aria-expanded')).toBe('true');
  fireEvent.click(row);
  expect(onToggle).toHaveBeenCalledTimes(1);
  update(<ListItem title="الفروع" onPress={onToggle} isExpanded={false} />);
  expect(screen.getByRole('button', { name: 'الفروع' }).getAttribute('aria-expanded')).toBe(
    'false',
  );
  update(<ListItem title="الفروع" onPress={onToggle} />);
  expect(screen.getByRole('button', { name: 'الفروع' }).hasAttribute('aria-expanded')).toBe(false);
});

test('a horizontal list starts again after a change of the direction', () => {
  const list = (
    <HorizontalList testID="list">
      <Chip label="a" isSelected={false} onPress={() => undefined} />
    </HorizontalList>
  );
  const { turn } = show(list, 'ltr');
  const before = screen.getByTestId('list');
  turn('ltr');
  expect(screen.getByTestId('list')).toBe(before);
  turn('rtl');
  expect(screen.getByTestId('list')).not.toBe(before);
});

test('[T0.9-01] the row whose thing is open beside the list is the current one for a screen reader', () => {
  show(
    <>
      <ListItem title="اللغة" onPress={() => undefined} isSelected />
      <ListItem title="الوقت" onPress={() => undefined} />
      <ListItem title="عن دوّن" isSelected />
    </>,
  );
  expect(screen.getByRole('button', { name: 'اللغة' }).getAttribute('aria-current')).toBe('page');
  expect(screen.getByRole('button', { name: 'الوقت' }).getAttribute('aria-current')).toBeNull();
  expect(screen.getByText('عن دوّن').closest('[aria-current]')?.getAttribute('aria-current')).toBe(
    'page',
  );
});

test('a right click opens the menu of a row where it was, and the context-menu key at the row', async () => {
  const onOpen = vi.fn();
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(0, 100, 390, 56),
  );
  show(<ListItem title="اتصل" onPress={vi.fn()} menu={{ label: 'أكتر عن «اتصل»', onOpen }} />);
  const row = screen.getByRole('button', { name: 'اتصل' });
  const opened = fireEvent.contextMenu(row, { clientX: 40, clientY: 120, pageX: 40, pageY: 120 });
  expect(opened).toBe(false); // the browser's own menu does not show
  expect(onOpen).toHaveBeenLastCalledWith({ x: 40, y: 120, width: 0, height: 0 });
  fireEvent.contextMenu(row, { pageX: 0, pageY: 0 });
  // A browser measures the row a moment later.
  await waitFor(() => {
    expect(onOpen).toHaveBeenCalledTimes(2);
  });
  expect(onOpen.mock.lastCall?.[0]).toMatchObject({ width: 390, height: 56 });
});

test('a row without a menu leaves the right click to the browser', () => {
  show(<ListItem title="اتصل" onPress={vi.fn()} />);
  expect(fireEvent.contextMenu(screen.getByRole('button', { name: 'اتصل' }))).toBe(true);
});
