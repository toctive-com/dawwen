// SPDX-License-Identifier: AGPL-3.0-only
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { LevelGrid, type LevelGridCell } from '../src/index.js';
import { show } from './show.js';

afterEach(cleanup);

const CELLS: LevelGridCell[] = [
  { key: '9', title: '9:00 ص', level: 'متوسطة', strength: 'medium', readerLabel: '9:00 ص: متوسطة' },
  {
    key: '10',
    title: '10:00 ص',
    level: 'عالية',
    strength: 'strong',
    readerLabel: '10:00 ص: عالية',
  },
  { key: '23', title: '11:00 م', level: 'راحة', strength: 'none', readerLabel: '11:00 م: راحة' },
];

test('each cell is a button that says its title and level in words, in the order given', () => {
  const onPress = vi.fn();
  show(<LevelGrid label="الطاقة بالساعة" cells={CELLS} onPress={onPress} />);
  expect(screen.getByRole('list', { name: 'الطاقة بالساعة' })).toBeTruthy();
  const buttons = screen.getAllByRole('button');
  expect(buttons.map((button) => button.getAttribute('aria-label'))).toEqual([
    '9:00 ص: متوسطة',
    '10:00 ص: عالية',
    '11:00 م: راحة',
  ]);
  expect(buttons[1]?.textContent).toBe('10:00 صعالية');
  fireEvent.click(screen.getByRole('button', { name: '11:00 م: راحة' }));
  expect(onPress).toHaveBeenCalledWith(2);
});
