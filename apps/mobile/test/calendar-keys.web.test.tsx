// SPDX-License-Identifier: AGPL-3.0-only
// The browser's half of the calendar (E4 F4.5 AC 5, T4.5-09): keys on a focused block move it along the screen (→ is a
// day later in English and a day earlier in Arabic), ↑/↓ a quarter hour, Shift resizes, and a right click or the
// context-menu key opens its menu. Jest runs as a phone, so the platform is the web's here.
import { DirectionProvider, ToastProvider } from '@dawwen/ui';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { type HostInstance, Platform, View } from 'react-native';
import { CalendarView, DRAG_HOLD_MS, startsDrag } from '../src/calendar/calendar-view';
import type { CalendarEntry, Move } from '../src/calendar/model';
import { createFormat } from '@dawwen/i18n';
import { I18nProvider } from '../src/i18n';
import { AppThemeProvider } from '../src/theme';

jest.mock('@tauri-apps/api/core', () => ({ isTauri: jest.fn(() => false) }));
jest.mock('expo-localization', () => ({ getLocales: () => [{ languageTag: 'en-US' }] }));

const EVENT: CalendarEntry = {
  key: 'event:e',
  itemId: 'e',
  kind: 'event',
  title: 'Supplier meeting',
  start: new Date('2027-01-04T10:00:00+02:00'),
  end: new Date('2027-01-04T11:00:00+02:00'),
  movable: 'time',
  dates: {
    scheduled_for: null,
    start_at: '2027-01-04T08:00:00.000Z',
    end_at: '2027-01-04T09:00:00.000Z',
  },
};

let measure: jest.SpyInstance;

beforeEach(() => {
  jest.replaceProperty(Platform, 'OS', 'web');
  const native = View.prototype as Pick<HostInstance, 'measureInWindow'>;
  measure = jest.spyOn(native, 'measureInWindow').mockImplementation((answer) => {
    answer(300, 100, 48, 48);
  });
});
afterEach(() => {
  measure.mockRestore();
});

const tree = (
  direction: 'ltr' | 'rtl',
  onMove: (entry: CalendarEntry, move: Move) => void,
  entries: readonly CalendarEntry[] = [EVENT],
  view: 'week' | 'day' | 'month' = 'week',
  onOpen: (entry: CalendarEntry) => void = jest.fn(),
) => (
  <I18nProvider>
    <AppThemeProvider>
      <DirectionProvider direction={direction}>
        <ToastProvider closeLabel="x" route="/w">
          <CalendarView
            view={view}
            anchor="2027-01-06"
            today="2027-01-06"
            now={new Date('2027-01-06T10:00:00+02:00')}
            zone="Africa/Cairo"
            weekStart={6}
            workDays={[0, 1, 2, 3, 4]}
            entries={entries}
            format={createFormat({ locale: 'en', timeZone: 'Africa/Cairo' })}
            onChangeView={jest.fn()}
            onChangeAnchor={jest.fn()}
            onOpen={onOpen}
            onMove={onMove}
          />
        </ToastProvider>
      </DirectionProvider>
    </AppThemeProvider>
  </I18nProvider>
);

async function show(direction: 'ltr' | 'rtl') {
  const onMove = jest.fn<undefined, [CalendarEntry, Move]>();
  const shown = await render(tree(direction, onMove));
  return Object.assign(onMove, { shown });
}

/** The event a day later, as the rows give it back after the move. */
const MOVED: CalendarEntry = {
  ...EVENT,
  start: new Date('2027-01-05T10:00:00+02:00'),
  end: new Date('2027-01-05T11:00:00+02:00'),
};

/** A key on the focused block; returns whether the block took it. */
async function key(name: string, { shiftKey = false } = {}): Promise<boolean> {
  let isTaken = false;
  await fireEvent(screen.getByTestId('entry-press-event:e'), 'keyDown', {
    key: name,
    shiftKey,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    preventDefault: () => {
      isTaken = true;
    },
  });
  return isTaken;
}

test.each([
  ['ltr', 1],
  ['rtl', -1],
] as const)(
  '[F4.5-AC5] in %s, → moves a block %i day along the screen',
  async (direction, days) => {
    const onMove = await show(direction);
    expect(await key('ArrowRight')).toBe(true);
    expect(onMove).toHaveBeenLastCalledWith(EVENT, { days, minutes: 0 });
    expect(await key('ArrowLeft')).toBe(true);
    expect(onMove).toHaveBeenLastCalledWith(EVENT, { days: -days, minutes: 0 });
  },
);

test('[F4.5-AC5] ↑/↓ move a quarter hour, Shift makes it shorter or longer, and other keys are the page’s', async () => {
  const onMove = await show('ltr');
  await key('ArrowDown');
  expect(onMove).toHaveBeenLastCalledWith(EVENT, { days: 0, minutes: 15 });
  await key('ArrowUp', { shiftKey: true });
  expect(onMove).toHaveBeenLastCalledWith(EVENT, { days: 0, minutes: -15, isResize: true });
  expect(await key('a')).toBe(false);
  expect(onMove).toHaveBeenCalledTimes(2);
});

test('a right click and the context-menu key open the menu of the block, with "Move to" the days of the week', async () => {
  await show('ltr');
  await fireEvent(screen.getByTestId('entry-press-event:e'), 'contextMenu', {
    preventDefault: jest.fn(),
    nativeEvent: { pageX: 40, pageY: 50 },
  });
  expect(await screen.findByTestId('calendar-menu')).toBeOnTheScreen();
  expect(screen.getByTestId('menu-move-2027-01-02')).toBeOnTheScreen();
  expect(screen.queryByTestId('menu-move-2027-01-04')).toBeNull();
  expect(screen.getByTestId('menu-longer')).toBeOnTheScreen();
  expect(await key('ContextMenu')).toBe(true);
});

describe('the focus after a move', () => {
  let focus: jest.SpyInstance;
  beforeEach(() => {
    const native = View.prototype as Pick<HostInstance, 'focus'>;
    focus = jest.spyOn(native, 'focus').mockImplementation(() => undefined);
  });
  afterEach(() => {
    focus.mockRestore();
    jest.useRealTimers();
  });

  test('[F4.5-AC5] a block moved a day with a key shows under its new day with the focus on it', async () => {
    const onMove = await show('ltr');
    await key('ArrowRight');
    expect(onMove).toHaveBeenLastCalledWith(EVENT, { days: 1, minutes: 0 });
    await onMove.shown.rerender(tree('ltr', onMove, [MOVED]));
    const moved = within(screen.getByTestId('day-2027-01-05')).getByTestId('entry-press-event:e');
    expect(focus).toHaveBeenCalledTimes(1);
    expect((focus.mock.contexts[0] as { props: { testID?: string } }).props.testID).toBe(
      (moved.props as { testID: string }).testID,
    );
    // Once: a later render of the same block leaves the focus where the owner put it.
    await onMove.shown.rerender(tree('ltr', onMove, [EVENT]));
    expect(focus).toHaveBeenCalledTimes(1);
  });

  test('a block that shows again without a key, or long after it, does not take the focus', async () => {
    const onMove = await show('ltr');
    await onMove.shown.rerender(tree('ltr', onMove, [MOVED]));
    expect(focus).not.toHaveBeenCalled();
    jest.useFakeTimers({ now: Date.now() });
    await key('ArrowRight');
    jest.advanceTimersByTime(5000);
    await onMove.shown.rerender(tree('ltr', onMove, [EVENT]));
    expect(focus).not.toHaveBeenCalled();
  });
});

describe('a drag starts', () => {
  test.each([
    ['a mouse, at once', { dx: 7, dy: 0, heldMs: 0, isMouse: true }, true],
    ['nothing under the slop', { dx: 6, dy: -6, heldMs: 1000, isMouse: true }, false],
    ['a swipe of a finger: it scrolls', { dx: 0, dy: 40, heldMs: 120, isMouse: false }, false],
    ['a finger that rested first', { dx: 0, dy: 40, heldMs: DRAG_HOLD_MS, isMouse: false }, true],
    ['a finger that rested but did not move', { dx: 2, dy: 3, heldMs: 900, isMouse: false }, false],
  ])('%s', (_, gesture, starts) => {
    expect(startsDrag(gesture)).toBe(starts);
  });
});

type Part = ReturnType<typeof screen.getByTestId>;

/** The text of a part as a browser has it: its text nodes one after the other, with nothing put between them. */
function pageText(node: Part | string): string {
  if (typeof node === 'string') return node;
  return node.children.map(pageText).join('');
}

const nameOf = (node: Part) =>
  (node.props as { accessibilityLabel?: string; 'aria-label'?: string }).accessibilityLabel ??
  (node.props as { 'aria-label'?: string })['aria-label'] ??
  '';

test.each(['week', 'day', 'month'] as const)(
  'in the %s view, the name of each day head starts with its text as the page joins it (WCAG 2.5.3)',
  async (view) => {
    await render(tree('ltr', jest.fn(), [EVENT], view));
    const heads = screen.getAllByTestId(/^(cell-)?head-\d{4}-\d{2}-\d{2}$/);
    expect(heads.length).toBeGreaterThan(0);
    for (const head of heads) {
      const text = pageText(head);
      // "Sat 2 24", not "Sat224": the parts bring their own spaces.
      expect(text).toMatch(/\S \S/);
      expect(nameOf(head).startsWith(text)).toBe(true);
    }
  },
);

/** A pointer event as the responder gets it: where it is on the page, when, and from a mouse or a finger. */
function pointer(type: string, x: number, y: number, timestamp: number) {
  const touch = { pageX: x, pageY: y, timestamp };
  return {
    nativeEvent: {
      type,
      pageX: x,
      pageY: y,
      timestamp,
      touches: type.endsWith('up') || type.endsWith('end') ? [] : [touch],
      changedTouches: [touch],
    },
    touchHistory: {
      numberActiveTouches: 1,
      indexOfSingleActiveTouch: 0,
      mostRecentTimeStamp: timestamp,
      touchBank: [
        {
          touchActive: true,
          startPageX: x,
          startPageY: y,
          startTimeStamp: timestamp,
          currentPageX: x,
          currentPageY: y,
          currentTimeStamp: timestamp,
          previousPageX: x,
          previousPageY: y,
          previousTimeStamp: timestamp,
        },
      ],
    },
  };
}

type Handlers = Record<
  | 'onStartShouldSetResponderCapture'
  | 'onMoveShouldSetResponderCapture'
  | 'onResponderGrant'
  | 'onResponderMove'
  | 'onResponderRelease',
  (event: ReturnType<typeof pointer>) => unknown
>;

describe('a drag with the mouse', () => {
  async function showDraggable() {
    const onMove = jest.fn<undefined, [CalendarEntry, Move]>();
    const onOpen = jest.fn<undefined, [CalendarEntry]>();
    await render(tree('ltr', onMove, [EVENT], 'week', onOpen));
    // Jest has no layout: each day column is 100 points wide.
    await fireEvent(screen.getByTestId('day-2027-01-02'), 'layout', {
      nativeEvent: { layout: { width: 100, height: 1152 } },
    });
    const handlers = screen.getByTestId('entry-event:e').props as Handlers;
    return { onMove, onOpen, handlers };
  }

  test('[F4.5-AC4] moves by where the mouse went, even when its moves share a time stamp as in WebKit', async () => {
    const { onMove, handlers } = await showDraggable();
    await act(() => {
      expect(handlers.onStartShouldSetResponderCapture(pointer('mousedown', 350, 400, 10))).toBe(
        false,
      );
      expect(handlers.onMoveShouldSetResponderCapture(pointer('mousemove', 360, 400, 11))).toBe(
        true,
      );
      handlers.onResponderGrant(pointer('mousemove', 360, 400, 11));
      // The same time stamp: the responder does not count this move.
      handlers.onResponderMove(pointer('mousemove', 480, 400, 11));
      handlers.onResponderRelease(pointer('mouseup', 550, 400, 11));
    });
    expect(onMove).toHaveBeenCalledTimes(1);
    expect(onMove).toHaveBeenLastCalledWith(EVENT, { days: 2, minutes: 0 });
  });

  test('[F4.5-AC4] the click that the mouse sends after a drag does not open the item; the next one does', async () => {
    const { onOpen, handlers } = await showDraggable();
    await act(() => {
      handlers.onStartShouldSetResponderCapture(pointer('mousedown', 350, 400, 10));
      handlers.onMoveShouldSetResponderCapture(pointer('mousemove', 360, 400, 11));
      handlers.onResponderGrant(pointer('mousemove', 360, 400, 11));
      handlers.onResponderRelease(pointer('mouseup', 450, 400, 12));
    });
    await fireEvent.press(screen.getByTestId('entry-press-event:e'));
    expect(onOpen).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('entry-press-event:e'));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  test('a quick swipe of a finger does not take the block, and a finger that rested does', async () => {
    const { handlers } = await showDraggable();
    handlers.onStartShouldSetResponderCapture(pointer('touchstart', 350, 400, 1000));
    expect(handlers.onMoveShouldSetResponderCapture(pointer('touchmove', 350, 460, 1100))).toBe(
      false,
    );
    handlers.onStartShouldSetResponderCapture(pointer('touchstart', 350, 400, 2000));
    expect(
      handlers.onMoveShouldSetResponderCapture(pointer('touchmove', 350, 460, 2000 + DRAG_HOLD_MS)),
    ).toBe(true);
  });
});
