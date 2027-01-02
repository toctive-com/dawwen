// SPDX-License-Identifier: AGPL-3.0-only
import type { ItemPriority, ItemStatus } from '@dawwen/core';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import {
  ChoiceCards,
  Menu,
  type MenuItem,
  MenuPanel,
  Popover,
  PriorityIcon,
  ProgressRing,
  SegmentedControl,
  StatusButton,
  StatusIcon,
  Tabs,
  Text,
  WorkspaceBadge,
  WorkspacePill,
} from '../src/index.js';
import { RadioList } from '../src/components/radio-list.js';
import { show } from './show.js';

beforeEach(() => {
  vi.restoreAllMocks();
});
afterEach(cleanup);

const key = (name: string) => {
  fireEvent.keyDown(document.activeElement!, { key: name });
};

const DAYS = [
  { value: 'day', label: 'Day' },
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
] as const;
type Day = (typeof DAYS)[number]['value'];

const onChange = vi.fn();
function View() {
  const [value, setValue] = useState<Day>('day');
  const change = (next: Day) => {
    onChange(next);
    setValue(next);
  };
  return <SegmentedControl label="View" options={DAYS} value={value} onChange={change} />;
}
const chosen = () => screen.getByRole('radio', { checked: true }).textContent;

test('a press chooses, and a press on the choice does nothing', () => {
  onChange.mockClear();
  show(<View />);
  expect(screen.getByRole('radiogroup', { name: 'View' })).toBeDefined();
  fireEvent.click(screen.getByRole('radio', { name: 'Week' }));
  fireEvent.click(screen.getByRole('radio', { name: 'Week' }));
  expect(chosen()).toBe('Week');
  expect(onChange).toHaveBeenCalledTimes(1);
});

test.each([
  ['ltr', 'ArrowRight', 'ArrowLeft'],
  ['rtl', 'ArrowLeft', 'ArrowRight'],
] as const)('arrows move along the choices as they look (%s)', (direction, next, previous) => {
  show(<View />, direction);
  expect(screen.getAllByRole('radio').map((radio) => radio.tabIndex)).toEqual([0, -1, -1]);
  screen.getByRole('radio', { name: 'Day' }).focus();
  key(next);
  expect(chosen()).toBe('Week');
  expect(document.activeElement?.textContent).toBe('Week');
  key(previous);
  key(previous);
  expect(chosen()).toBe('Month');
  key('Home');
  expect(chosen()).toBe('Day');
  key('End');
  expect(chosen()).toBe('Month');
  key('a');
  fireEvent.keyDown(document.activeElement!, { key: 'Home', altKey: true });
  expect(chosen()).toBe('Month');
});

const CARDS = [
  { value: 'a', label: 'الاسم: حسن', children: <Text isContent>حسن</Text> },
  { value: 'b', label: 'الاسم: حسن المخزن', children: <Text isContent>حسن المخزن</Text> },
] as const;
type Card = (typeof CARDS)[number]['value'];

/** `initial` null: no card chosen yet. */
function Cards({ initial = 'a' }: { initial?: Card | null }) {
  const [value, setValue] = useState<Card | undefined>(initial ?? undefined);
  return (
    <ChoiceCards
      label="الاسم"
      cards={CARDS}
      value={value}
      onChange={(next) => {
        onChange(next);
        setValue(next);
      }}
    />
  );
}
const card = (name: string) => screen.getByRole('radio', { name });

test('choice cards: a radiogroup whose cards say their label, the chosen one with a check; a press chooses', () => {
  onChange.mockClear();
  show(<Cards />);
  expect(screen.getByRole('radiogroup', { name: 'الاسم' })).toBeDefined();
  expect(card('الاسم: حسن').getAttribute('aria-checked')).toBe('true');
  expect(card('الاسم: حسن المخزن').getAttribute('aria-checked')).toBe('false');
  // The check is drawn only in the chosen card: the colour of the edge is not the only signal.
  expect(card('الاسم: حسن').querySelector('svg')).not.toBeNull();
  expect(card('الاسم: حسن المخزن').querySelector('svg')).toBeNull();
  fireEvent.click(card('الاسم: حسن المخزن'));
  fireEvent.click(card('الاسم: حسن المخزن'));
  expect(card('الاسم: حسن المخزن').getAttribute('aria-checked')).toBe('true');
  expect(onChange).toHaveBeenCalledTimes(1);
});

test.each([
  ['ltr', 'ArrowRight', 'ArrowLeft'],
  ['rtl', 'ArrowLeft', 'ArrowRight'],
] as const)(
  'choice cards: Tab stops at the chosen card, and arrows move and choose as they look (%s)',
  (direction, next, previous) => {
    onChange.mockClear();
    show(<Cards />, direction);
    expect(screen.getAllByRole('radio').map((radio) => radio.tabIndex)).toEqual([0, -1]);
    card('الاسم: حسن').focus();
    key(next);
    expect(document.activeElement).toBe(card('الاسم: حسن المخزن'));
    expect(card('الاسم: حسن المخزن').getAttribute('aria-checked')).toBe('true');
    expect(screen.getAllByRole('radio').map((radio) => radio.tabIndex)).toEqual([-1, 0]);
    key(previous);
    expect(card('الاسم: حسن').getAttribute('aria-checked')).toBe('true');
    key('End');
    expect(card('الاسم: حسن المخزن').getAttribute('aria-checked')).toBe('true');
    expect(onChange.mock.calls.map(([value]) => value as string)).toEqual(['b', 'a', 'b']);
  },
);

test('choice cards with none chosen: Tab stops at the first card', () => {
  show(<Cards initial={null} />);
  expect(screen.getAllByRole('radio').map((radio) => radio.tabIndex)).toEqual([0, -1]);
  expect(screen.queryByRole('radio', { checked: true })).toBeNull();
});

test('a tab names the part of the page that it shows', () => {
  function Page() {
    const [value, setValue] = useState<'a' | 'b'>('a');
    const tabs = [
      { value: 'a', label: 'التفاصيل' },
      { value: 'b', label: 'السجل' },
    ] as const;
    return (
      <Tabs label="الملاحظة" tabs={tabs} value={value} onChange={setValue}>
        <Text>{value}</Text>
      </Tabs>
    );
  }
  show(<Page />);
  expect(screen.getByRole('tablist', { name: 'الملاحظة' })).toBeDefined();
  expect(screen.getByRole('tabpanel', { name: 'التفاصيل' }).textContent).toBe('a');
  expect(screen.getAllByRole('tab').map((tab) => tab.tabIndex)).toEqual([0, -1]);
  screen.getByRole('tab', { name: 'التفاصيل' }).focus();
  key('ArrowLeft');
  expect(screen.getByRole('tab', { selected: true }).textContent).toBe('السجل');
  expect(screen.getByRole('tabpanel', { name: 'السجل' }).textContent).toBe('b');
  fireEvent.click(screen.getByRole('tab', { name: 'التفاصيل' }));
  expect(screen.getByRole('tabpanel').textContent).toBe('a');
});

const items = (onPress: () => void = vi.fn()): [MenuItem, ...MenuItem[]] => [
  { label: 'عدّل', onPress },
  { label: 'انقل', isDisabled: true, onPress },
  { label: 'احذف', icon: 'trash-2', isDanger: true, onPress },
];
/** Where the button is in a window of 1024 × 768. jsdom has no layout. */
const putButtonAt = (x: number, y: number) => {
  vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(1024);
  vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(768);
  fireEvent(window, new Event('resize'));
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(x, y, 48, 48),
  );
};
const openMenu = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'أكتر' }));
  const menu = await screen.findByRole('menu', { name: 'أكتر' });
  // It takes the focus a moment after it shows.
  await waitFor(() => {
    expect(menu.contains(document.activeElement)).toBe(true);
  });
  return menu;
};

test('a menu runs an action and goes away', async () => {
  const onPress = vi.fn();
  show(<Menu label="أكتر" items={items(onPress)} />);
  const button = screen.getByRole('button', { name: 'أكتر' });
  expect(button.getAttribute('aria-haspopup')).toBe('menu');
  expect(button.getAttribute('aria-expanded')).toBe('false');
  await openMenu();
  expect(button.getAttribute('aria-expanded')).toBe('true');
  fireEvent.click(screen.getByRole('menuitem', { name: 'انقل' }));
  expect(onPress).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('menuitem', { name: 'احذف' }));
  expect(onPress).toHaveBeenCalledTimes(1);
  expect(button.getAttribute('aria-expanded')).toBe('false');
  expect(screen.queryByRole('menu')).toBeNull();
  await new Promise((done) => setTimeout(done, 700));
  expect(onPress).toHaveBeenCalledTimes(1); // and not again by the timer
});

test('the button has the focus again before an action opens something', async () => {
  let focused: Element | null = null;
  const onPress = () => {
    focused = document.activeElement;
  };
  show(<Menu label="أكتر" items={items(onPress)} />);
  const button = screen.getByRole('button', { name: 'أكتر' });
  button.focus();
  await openMenu();
  fireEvent.click(screen.getByRole('menuitem', { name: 'عدّل' }));
  expect(focused).toBe(button);
});

test('arrows move in a menu without running anything, and the space bar runs it', async () => {
  const onPress = vi.fn();
  show(<Menu label="أكتر" items={items(onPress)} />);
  await openMenu();
  expect(document.activeElement?.textContent).toBe('عدّل');
  key('ArrowDown');
  expect(document.activeElement?.textContent).toBe('احذف'); // not the one that cannot be used
  key('ArrowDown');
  expect(document.activeElement?.textContent).toBe('عدّل');
  key('ArrowUp');
  expect(onPress).not.toHaveBeenCalled();
  key(' ');
  expect(onPress).toHaveBeenCalledTimes(1);
});

test.each([
  ['rtl', 10, 10, { right: 'auto', left: '10px', top: '62px', bottom: 'auto' }],
  ['rtl', 966, 10, { right: '10px', left: 'auto', top: '62px', bottom: 'auto' }],
  ['ltr', 10, 700, { right: 'auto', left: '10px', top: 'auto', bottom: '72px' }],
  ['ltr', 966, 700, { right: '10px', left: 'auto', top: 'auto', bottom: '72px' }],
] as const)('a menu opens into the window (%s, %d, %d)', async (direction, x, y, expected) => {
  putButtonAt(x, y);
  show(<Menu label="أكتر" items={items()} />, direction);
  const { right, left, top, bottom } = getComputedStyle(await openMenu());
  const set = (side: string) => side || 'auto';
  expect({ right: set(right), left: set(left), top: set(top), bottom: set(bottom) }).toEqual(
    expected,
  );
});

test('a menu closes when the window changes its size', async () => {
  putButtonAt(10, 10);
  show(<Menu label="أكتر" items={items()} />);
  await openMenu();
  fireEvent(window, new Event('resize')); // a zoom: the size is the same
  expect(screen.getByRole('menu')).toBeDefined();
  vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(600);
  fireEvent(window, new Event('resize'));
  expect(screen.queryByRole('menu')).toBeNull();
});

test.each(['rtl', 'ltr'] as const)(
  'a popover sits below its button on the side with the space, and closes from next to it (%s)',
  (direction) => {
    const onClose = vi.fn();
    vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(1024);
    vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(768);
    fireEvent(window, new Event('resize'));
    show(
      <Popover
        isOpen
        onClose={onClose}
        anchor={{ x: 966, y: 10, width: 48, height: 48 }}
        label="الشركات"
        testID="popover"
      >
        <Text>المطعم</Text>
      </Popover>,
      direction,
    );
    const panel = screen.getByTestId('popover');
    expect(panel.getAttribute('aria-label')).toBe('الشركات');
    expect(panel.textContent).toBe('المطعم');
    const { right, left, top } = getComputedStyle(panel);
    expect({ right, left: left || 'auto', top }).toEqual({
      right: '10px',
      left: 'auto',
      top: '62px',
    });
    const backdrop = screen.getByTestId('backdrop');
    fireEvent.mouseDown(backdrop, { button: 0, buttons: 1 });
    fireEvent.mouseUp(backdrop, { button: 0 });
    expect(onClose).toHaveBeenCalledTimes(1);
  },
);

test('a popover shows nothing until its button is measured', () => {
  show(
    <Popover isOpen onClose={vi.fn()} anchor={undefined} label="الشركات">
      <Text>المطعم</Text>
    </Popover>,
  );
  expect(screen.queryByText('المطعم')).toBeNull();
});

test('every priority and status says what it is and has a shape of its own', () => {
  // Records, so that a new value must come here too.
  const priorities = Object.keys({ 1: 0, 2: 0, 3: 0, 4: 0 } satisfies Record<ItemPriority, 0>);
  const statuses = Object.keys({
    inbox: 0,
    todo: 0,
    in_progress: 0,
    waiting: 0,
    done: 0,
    cancelled: 0,
    someday: 0,
  } satisfies Record<ItemStatus, 0>) as ItemStatus[];
  show(
    <>
      {priorities.map((priority) => (
        <PriorityIcon key={priority} priority={Number(priority) as ItemPriority} label={priority} />
      ))}
      {statuses.map((status) => (
        <StatusIcon key={status} status={status} label={status} />
      ))}
    </>,
  );
  const images = screen.getAllByRole('img');
  expect(images.map((image) => image.getAttribute('aria-label'))).toEqual([
    ...priorities,
    ...statuses,
  ]);
  const shapes = images.map((image) =>
    image.querySelector('svg')!.innerHTML.replaceAll(/stroke="[^"]*"/g, ''),
  );
  expect(new Set(shapes).size).toBe(images.length);
});

test('an icon next to its words is not said twice', () => {
  show(<PriorityIcon priority={1} label={null} />);
  expect(screen.queryByRole('img')).toBeNull();
});

test.each([
  [0.3, '30'],
  [0, '0'],
  [1.4, '100'],
  [-1, '0'],
  [Number.NaN, '0'],
])('a ring for %d says %s percent', (value, percent) => {
  show(<ProgressRing value={value} label="خلصت" />);
  const ring = screen.getByRole('progressbar', { name: 'خلصت' });
  expect(ring.getAttribute('aria-valuenow')).toBe(percent);
  const [, done] = ring.querySelectorAll('circle');
  const [drawn, whole] = (done?.getAttribute('stroke-dasharray') ?? '0,1')
    .split(/[ ,]+/)
    .map(Number);
  expect(Math.round((drawn! / whole!) * 100)).toBe(Number(percent));
});

test('a business shows its name, and can be a button', () => {
  const onPress = vi.fn();
  const workspace = { name: 'Toy shop', color: 'violet', icon: 'store' } as const;
  const { update } = show(<WorkspacePill workspace={workspace} />);
  expect(screen.getByText('Toy shop')).toBeDefined();
  expect(screen.queryByRole('button')).toBeNull();
  update(<WorkspacePill workspace={workspace} onPress={onPress} />);
  fireEvent.click(screen.getByRole('button', { name: 'Toy shop' }));
  expect(onPress).toHaveBeenCalledTimes(1);
});

test('a pill or a status that opens a panel says so, and whether it is open', () => {
  const workspace = { name: 'Toy shop', color: 'violet', icon: 'store' } as const;
  const { update } = show(<WorkspacePill workspace={workspace} onPress={vi.fn()} opens={false} />);
  const pill = screen.getByRole('button', { name: 'Toy shop' });
  expect([pill.getAttribute('aria-haspopup'), pill.getAttribute('aria-expanded')]).toEqual([
    'dialog',
    'false',
  ]);
  update(<StatusButton label="كل الشركات" icon="layout-grid" onPress={vi.fn()} opens />);
  const status = screen.getByRole('button', { name: 'كل الشركات' });
  expect(status.getAttribute('aria-expanded')).toBe('true');
  update(<StatusButton label="متزامن" icon="cloud-check" onPress={vi.fn()} />);
  expect(screen.getByRole('button', { name: 'متزامن' }).hasAttribute('aria-expanded')).toBe(false);
});

test('the badge of a business is only decoration: the name next to it says it', () => {
  const { container } = show(<WorkspaceBadge color="violet" icon="store" />);
  expect(container.querySelector('[aria-hidden="true"]')).not.toBeNull();
  expect(screen.queryByRole('img')).toBeNull();
});

const ROWS = [
  { key: 'all', title: 'كل الشركات', note: 'Ctrl+0', hint: 'الاختصار: Ctrl+0' },
  { key: 'w1', title: 'المطعم', isContent: true, subtitle: 'Zayed Kitchen' },
  { key: 'w2', title: 'Example Studio', isContent: true },
];

test('a radio list marks the chosen row, moves with up and down, and chooses with Enter or a press', () => {
  const onChoose = vi.fn();
  show(<RadioList label="تغيير الشركة" rows={ROWS} chosen="w1" onChoose={onChoose} />);
  const group = screen.getByRole('radiogroup', { name: 'تغيير الشركة' });
  const radios = screen.getAllByRole('radio');
  expect(radios.map((radio) => radio.getAttribute('aria-checked'))).toEqual([
    'false',
    'true',
    'false',
  ]);
  // Tab stops at the chosen row only.
  expect(radios.map((radio) => radio.getAttribute('tabindex'))).toEqual(['-1', '0', '-1']);
  expect(group.textContent).toContain('Zayed Kitchen');
  expect(group.textContent).toContain('Ctrl+0');

  radios[1]!.focus();
  key('ArrowDown');
  expect(document.activeElement).toBe(radios[2]);
  key('ArrowDown');
  expect(document.activeElement).toBe(radios[0]);
  key('ArrowUp');
  expect(document.activeElement).toBe(radios[2]);
  // Moving does not choose: choosing closes the switcher.
  expect(onChoose).not.toHaveBeenCalled();
  key(' ');
  expect(onChoose).toHaveBeenLastCalledWith('w2');
  fireEvent.click(screen.getByRole('radio', { name: 'كل الشركات' }));
  expect(onChoose).toHaveBeenLastCalledWith('all');
});

test('when the chosen row is not shown, Tab stops at the first one', () => {
  show(<RadioList label="تغيير الشركة" rows={ROWS.slice(0, 2)} chosen="w2" onChoose={vi.fn()} />);
  const radios = screen.getAllByRole('radio');
  expect(radios.map((radio) => radio.getAttribute('tabindex'))).toEqual(['0', '-1']);
  expect(radios.every((radio) => radio.getAttribute('aria-checked') === 'false')).toBe(true);
});

test('a menu of groups marks the chosen values, and the arrows go through all of its entries', async () => {
  const onStatus = vi.fn();
  const onTag = vi.fn();
  show(
    <MenuPanel
      isOpen
      onClose={vi.fn()}
      anchor={{ x: 10, y: 10, width: 0, height: 0 }}
      label="الحالة"
      groups={[
        {
          key: 'status',
          title: 'الحالة',
          choice: 'one',
          items: [
            { label: 'لسه', isChecked: true, onPress: onStatus },
            { label: 'شغال', isChecked: false, onPress: onStatus },
          ],
        },
        { key: 'tags', title: 'الوسوم', choice: 'many', items: [], empty: 'مفيش وسوم لسه' },
      ]}
    />,
  );
  const menu = await screen.findByRole('menu', { name: 'الحالة' });
  const radios = screen.getAllByRole('menuitemradio');
  expect(radios.map((radio) => radio.getAttribute('aria-checked'))).toEqual(['true', 'false']);
  expect(menu.textContent).toContain('الوسوم');
  expect(menu.textContent).toContain('مفيش وسوم لسه');
  await waitFor(() => {
    expect(document.activeElement).toBe(radios[0]);
  });
  key('ArrowDown');
  expect(document.activeElement).toBe(radios[1]);
  fireEvent.click(radios[1]!);
  // It runs once the menu has gone (see `Menu`).
  await waitFor(() => {
    expect(onStatus).toHaveBeenCalledTimes(1);
  });
  expect(onTag).not.toHaveBeenCalled();
});
