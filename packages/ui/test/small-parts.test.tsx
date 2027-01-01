// SPDX-License-Identifier: AGPL-3.0-only
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { Profiler } from 'react';
import { AccessibilityInfo } from 'react-native';
import { afterEach, expect, test, vi } from 'vitest';
import {
  Avatar,
  Badge,
  Checkbox,
  Chip,
  COLORS,
  EmptyState,
  initialsOf,
  Skeleton,
  StatusButton,
} from '../src/index.js';
import { show } from './show.js';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

test.each([
  ['حسن علي', 'ح ع'],
  ['حَسن', 'ح'],
  ['Ahmed Samir Ali', 'AS'],
  ['élodie', 'É'],
  ['  محمد   Smith ', 'م S'],
  ['(أحمد) 2', 'أ'],
  ['ʿAli ـحسن', 'A ح'],
  ['+20 100', ''],
  ['', ''],
])('the initials of "%s" are "%s"', (name, initials) => {
  expect(initialsOf(name)).toBe(initials);
});

test('an avatar has a name only when nobody wrote it next to it', () => {
  const { container, update } = show(<Avatar name="حسن علي" />);
  expect(screen.queryByRole('img')).toBeNull();
  expect(container.querySelector('[aria-hidden="true"]')?.textContent).toBe('ح ع');
  update(<Avatar name="حسن علي" isAlone />);
  expect(screen.getByRole('img', { name: 'حسن علي' })).toBeDefined();
  update(<Avatar name="123" isAlone />);
  expect(screen.getByRole('img').querySelector('svg')).not.toBeNull();
});

test('a badge has the colours of its tone', () => {
  show(<Badge label="متأخر" tone="warning" icon="triangle-alert" />);
  expect(COLORS.light.onWarning).toBe('#ffffff');
  expect(getComputedStyle(screen.getByText('متأخر')).color).toBe('rgb(255, 255, 255)');
});

test('a state that opens its details says it in words, and colours only its icon', () => {
  const onPress = vi.fn();
  show(<StatusButton label="غير متصل" icon="cloud-off" tone="danger" onPress={onPress} />);
  const status = screen.getByRole('button', { name: 'غير متصل' });
  expect(getComputedStyle(screen.getByText('غير متصل')).color).not.toBe(
    getComputedStyle(status.querySelector('svg') as Element).color,
  );
  fireEvent.click(status);
  expect(onPress).toHaveBeenCalledTimes(1);
});

test('a chip can be switched on and shows it with a mark, not only with a colour', () => {
  const onPress = vi.fn();
  const { update } = show(<Chip label="مهم" isSelected={false} onPress={onPress} />);
  const chip = screen.getByRole('checkbox', { name: 'مهم' });
  expect(chip.getAttribute('aria-checked')).toBe('false');
  expect(chip.querySelector('svg')).toBeNull();
  fireEvent.click(chip);
  expect(onPress).toHaveBeenCalledTimes(1);
  update(<Chip label="مهم" isSelected onPress={onPress} />);
  expect(screen.getByRole('checkbox').getAttribute('aria-checked')).toBe('true');
  expect(screen.getByRole('checkbox').querySelector('svg')).not.toBeNull();
});

test('a tag can be taken away, and its name follows its own language', () => {
  const onRemove = vi.fn();
  show(<Chip label="invoices" isContent removeLabel="شيل invoices" onRemove={onRemove} />);
  expect(screen.queryByRole('checkbox')).toBeNull();
  expect(getComputedStyle(screen.getByText('invoices')).direction).toBe('ltr');
  fireEvent.click(screen.getByRole('button', { name: 'شيل invoices' }));
  expect(onRemove).toHaveBeenCalledTimes(1);
});

test('a chip that opens its choices says so, and whether they are open', () => {
  const onPress = vi.fn();
  const { update } = show(
    <Chip label="To do" readerLabel="Status: To do" opens={false} onPress={onPress} />,
  );
  const chip = screen.getByRole('button', { name: 'Status: To do' });
  expect(chip.getAttribute('aria-haspopup')).toBe('menu');
  expect(chip.getAttribute('aria-expanded')).toBe('false');
  expect(chip.querySelector('svg')).not.toBeNull(); // the chevron
  fireEvent.click(chip);
  expect(onPress).toHaveBeenCalledTimes(1);
  update(<Chip label="To do" readerLabel="Status: To do" opens onPress={onPress} isSmall />);
  const small = screen.getByRole('button', { name: 'Status: To do' });
  expect(small.getAttribute('aria-expanded')).toBe('true');
  expect(small.querySelector('svg')).toBeNull(); // a small chip of a row has no room for it
});

test('a chip that only shows a value is no button, and says what the value is', () => {
  show(<Chip label="بدون مشروع" readerLabel="المشروع: بدون مشروع" icon="briefcase" isStatic />);
  expect(screen.queryByRole('button')).toBeNull();
  expect(screen.getByLabelText('المشروع: بدون مشروع').textContent).toBe('بدون مشروع');
});

test('a checkbox says what pressing does and whether it is ticked, with a mark and not only a colour', () => {
  const onPress = vi.fn();
  const { update } = show(<Checkbox label="إكمال «اتصل»" isChecked={false} onPress={onPress} />);
  const box = screen.getByRole('checkbox', { name: 'إكمال «اتصل»' });
  expect(box.getAttribute('aria-checked')).toBe('false');
  const empty = box.innerHTML;
  fireEvent.click(box);
  expect(onPress).toHaveBeenCalledTimes(1);
  update(<Checkbox label="فتح «اتصل» تاني" isChecked onPress={onPress} />);
  const ticked = screen.getByRole('checkbox', { name: 'فتح «اتصل» تاني' });
  expect(ticked.getAttribute('aria-checked')).toBe('true');
  expect(ticked.innerHTML).not.toBe(empty);
});

test('an empty list says what to do next', () => {
  const onPress = vi.fn();
  show(
    <EmptyState
      icon="mic"
      title="مفيش ملاحظات"
      message="سجّل أول واحدة"
      action={{ label: 'سجّل', onPress }}
    />,
  );
  expect(screen.getByRole('heading', { name: 'مفيش ملاحظات' })).toBeDefined();
  expect(screen.getByText('سجّل أول واحدة')).toBeDefined();
  fireEvent.click(screen.getByRole('button', { name: 'سجّل' }));
  expect(onPress).toHaveBeenCalledTimes(1);
});

test('screen readers skip the shape of something that is loading', () => {
  const { container } = show(<Skeleton width={120} height={16} />);
  const shape = container.querySelector('[aria-hidden="true"]')!;
  expect(getComputedStyle(shape)).toMatchObject({ width: '120px', height: '16px' });
});

test('the browser animates a skeleton, and React does not render it on every frame', async () => {
  const onRender = vi.fn();
  const { container } = show(
    <Profiler id="skeleton" onRender={onRender}>
      <Skeleton />
    </Profiler>,
  );
  const shape = container.querySelector('[aria-hidden="true"]')!;
  const { animationDuration, animationName } = getComputedStyle(shape);
  expect(animationDuration).toBe('1.8s');
  const rules = [...document.styleSheets].flatMap((sheet) => [...sheet.cssRules]);
  expect(rules.map((rule) => rule.cssText).join()).toContain(`@keyframes ${animationName}`);
  const renders = onRender.mock.calls.length;
  await new Promise((done) => setTimeout(done, 200));
  expect(onRender.mock.calls.length - renders).toBeLessThan(3);
});

test('a skeleton stands still for somebody who does not want movement', async () => {
  vi.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  const { container } = show(<Skeleton />);
  const shape = container.querySelector('[aria-hidden="true"]')!;
  expect(getComputedStyle(shape).animationDuration).toBe('1.8s'); // the answer of the device comes later
  await waitFor(() => {
    expect(getComputedStyle(shape).animationDuration).not.toBe('1.8s');
  });
});
