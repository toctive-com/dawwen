// SPDX-License-Identifier: AGPL-3.0-only
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { type NavigationEntry, NavigationBar, Sidebar } from '../src/index.js';
import { show } from './show.js';

afterEach(cleanup);

const entries = (
  selected: string,
  onPress: (key: string) => void = () => undefined,
): NavigationEntry[] =>
  [
    ['today', 'النهارده', 'sun'],
    ['inbox', 'الوارد', 'inbox'],
    ['workspaces', 'الشغل', 'layout-grid'],
    ['me', 'أنا', 'user-round'],
  ].map(([key = '', label = '', icon]) => ({
    key,
    label,
    icon: icon as NavigationEntry['icon'],
    isSelected: key === selected,
    onPress: () => onPress(key),
  }));

test('[F4.7-AC11] the tab bar shows its tabs in reading order, with the chosen one said', () => {
  const onPress = vi.fn();
  show(<NavigationBar label="التنقل" entries={entries('inbox', onPress)} />);
  const bar = screen.getByRole('tablist', { name: 'التنقل' });
  expect(screen.getAllByRole('tab').map((tab) => tab.getAttribute('aria-label'))).toEqual([
    'النهارده',
    'الوارد',
    'الشغل',
    'أنا',
  ]);
  expect(screen.getByRole('tab', { name: 'الوارد' }).getAttribute('aria-selected')).toBe('true');
  expect(screen.getByRole('tab', { name: 'أنا' }).getAttribute('aria-selected')).toBe('false');
  // A row, so in an Arabic page the first tab is on the right.
  expect(getComputedStyle(bar).flexDirection).toBe('row');

  fireEvent.click(screen.getByRole('tab', { name: 'الشغل' }));
  expect(onPress).toHaveBeenCalledWith('workspaces');
});

test('each tab is at least 48 high and wide (Behavior 9)', () => {
  show(<NavigationBar label="Navigation" entries={entries('today')} />, 'ltr');
  for (const tab of screen.getAllByRole('tab')) {
    const style = getComputedStyle(tab);
    expect(Number.parseFloat(style.minHeight)).toBeGreaterThanOrEqual(48);
    expect(Number.parseFloat(style.minWidth)).toBeGreaterThanOrEqual(48);
  }
});

test('the sidebar has titled parts, a footer, and marks the current page', () => {
  const onPress = vi.fn();
  const [today, inbox, , me] = entries('today', onPress);
  show(
    <Sidebar
      label="التنقل"
      sections={[
        { key: 'main', entries: [today as NavigationEntry, inbox as NavigationEntry] },
        { key: 'system', title: 'النظام', entries: [me as NavigationEntry] },
      ]}
      footer={[{ ...(me as NavigationEntry), key: 'settings', label: 'الإعدادات' }]}
    />,
  );
  expect(screen.getByRole('navigation', { name: 'التنقل' })).toBeDefined();
  expect(screen.getByRole('heading', { name: 'النظام' })).toBeDefined();
  expect(screen.getAllByRole('link').map((link) => link.getAttribute('aria-label'))).toEqual([
    'النهارده',
    'الوارد',
    'أنا',
    'الإعدادات',
  ]);
  expect(screen.getByRole('link', { name: 'النهارده' }).getAttribute('aria-current')).toBe('page');
  expect(screen.getByRole('link', { name: 'الوارد' }).getAttribute('aria-current')).toBeNull();
  fireEvent.click(screen.getByRole('link', { name: 'الإعدادات' }));
  expect(onPress).toHaveBeenCalledWith('me');
});
