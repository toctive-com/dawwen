// SPDX-License-Identifier: AGPL-3.0-only
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { ListItem } from '../src/index.js';
import { show } from './show.js';

vi.mock('../src/components/swipe.js', () => {
  throw new Error('no network');
});

test('a row works without the swipe when that part cannot load', async () => {
  const onPress = vi.fn();
  const action = { label: 'خلصت', icon: 'check', tone: 'success', onAction: vi.fn() } as const;
  show(<ListItem title="كلّم المورد" onPress={onPress} startAction={action} />);
  const row = () => screen.getByRole('button', { name: 'كلّم المورد' });
  const waiting = row();
  await waitFor(
    () => {
      expect(row()).not.toBe(waiting);
    },
    { timeout: 4000 },
  );
  fireEvent.click(row());
  expect(onPress).toHaveBeenCalledTimes(1);
});
