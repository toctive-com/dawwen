// SPDX-License-Identifier: AGPL-3.0-only
// The browser's half of the calendar (E4 F4.5 AC 5, T4.5-09): keys on a focused block move it along the screen (→ is a
// day later in English and a day earlier in Arabic), ↑/↓ a quarter hour, Shift resizes, and a right click or the
// context-menu key opens its menu. Jest runs as a phone, so the platform is the web's here.
import { DirectionProvider, ToastProvider } from '@dawwen/ui';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { type HostInstance, Platform, View } from 'react-native';
import { CalendarView } from '../src/calendar/calendar-view';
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

async function show(direction: 'ltr' | 'rtl') {
  const onMove = jest.fn<undefined, [CalendarEntry, Move]>();
  await render(
    <I18nProvider>
      <AppThemeProvider>
        <DirectionProvider direction={direction}>
          <ToastProvider closeLabel="x" route="/w">
            <CalendarView
              view="week"
              anchor="2027-01-06"
              today="2027-01-06"
              now={new Date('2027-01-06T10:00:00+02:00')}
              zone="Africa/Cairo"
              weekStart={6}
              workDays={[0, 1, 2, 3, 4]}
              entries={[EVENT]}
              format={createFormat({ locale: 'en', timeZone: 'Africa/Cairo' })}
              onChangeView={jest.fn()}
              onChangeAnchor={jest.fn()}
              onOpen={jest.fn()}
              onMove={onMove}
            />
          </ToastProvider>
        </DirectionProvider>
      </AppThemeProvider>
    </I18nProvider>,
  );
  return onMove;
}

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
