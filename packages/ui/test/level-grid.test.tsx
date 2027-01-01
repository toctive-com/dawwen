// SPDX-License-Identifier: AGPL-3.0-only
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { LevelGrid, type LevelGridCell } from '../src/index.js';
import { show } from './show.js';

afterEach(cleanup);

const CELLS: LevelGridCell[] = [
  { key: '9', title: '9:00 ص', level: 'متوسطة', strength: 'medium' },
  {
    key: '10',
    title: '10:00 ص',
    level: 'عالية',
    strength: 'strong',
  },
  { key: '23', title: '11:00 م', level: 'راحة', strength: 'none' },
];

test('each cell is a button named by its visible title and level, in the order given', () => {
  const onPress = vi.fn();
  show(<LevelGrid label="الطاقة بالساعة" cells={CELLS} onPress={onPress} />);
  expect(screen.getByRole('list', { name: 'الطاقة بالساعة' })).toBeTruthy();
  const buttons = screen.getAllByRole('button');
  expect(buttons.map((button) => button.getAttribute('aria-label'))).toEqual([null, null, null]);
  expect(buttons.map((button) => button.textContent)).toEqual([
    '9:00 صمتوسطة',
    '10:00 صعالية',
    '11:00 مراحة',
  ]);
  fireEvent.click(buttons[2]!);
  expect(onPress).toHaveBeenCalledWith(2);
});
