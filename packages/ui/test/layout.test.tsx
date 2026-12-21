// SPDX-License-Identifier: AGPL-3.0-only
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, expect, test } from 'vitest';
import {
  ListDetail,
  Text,
  TextField,
  useNavigationPlace,
  useWindowClass,
  windowClassOf,
} from '../src/index.js';
import { show } from './show.js';

/** jsdom has no layout, so its window is 0 wide. */
function resize(width: number) {
  Object.defineProperty(document.documentElement, 'clientWidth', {
    value: width,
    configurable: true,
  });
  act(() => {
    window.dispatchEvent(new Event('resize'));
  });
}
afterEach(() => {
  cleanup();
  resize(0);
});

test.each([
  [320, 'compact'],
  [599.9, 'compact'],
  [600, 'medium'],
  [1023.9, 'medium'],
  [1024, 'expanded'],
  [2560, 'expanded'],
])('a window of %s is %s', (width, expected) => {
  expect(windowClassOf(width)).toBe(expected);
});

const Where = () => <Text>{`${useWindowClass()} ${useNavigationPlace()}`}</Text>;

test('the class and the place of the navigation follow the window', () => {
  resize(390);
  show(<Where />);
  screen.getByText('compact bottom');
  resize(820);
  screen.getByText('medium rail');
  resize(1280);
  screen.getByText('expanded sidebar');
});

/** Forgets its text when it goes away. */
function Field({ label }: { label: string }) {
  const [value, setValue] = useState('');
  return <TextField label={label} value={value} onChangeText={setValue} />;
}

const section = (isChosen: boolean) => (
  <ListDetail
    isChosen={isChosen}
    list={<Field label="Search" />}
    detail={<Field label="Draft" />}
  />
);

test('a wide window shows the list and the detail, a narrow one only one of them', () => {
  // Finds only what is visible.
  const seen = () =>
    screen.getAllByRole('textbox').map((field) => field.getAttribute('aria-label'));
  resize(1280);
  const { update } = show(section(false));
  expect(seen()).toEqual(['Search', 'Draft']);
  resize(390);
  expect(seen()).toEqual(['Search']);
  update(section(true));
  expect(seen()).toEqual(['Draft']);
  resize(820);
  expect(seen()).toEqual(['Search', 'Draft']);
});

test('what is typed stays in both parts while the window changes', () => {
  resize(1280);
  show(section(true));
  fireEvent.change(screen.getByLabelText('Search'), { target: { value: 'مورد' } });
  fireEvent.change(screen.getByLabelText('Draft'), { target: { value: 'كلّم المورد' } });
  for (const width of [820, 390, 820, 1280]) resize(width);
  expect(screen.getByLabelText<HTMLInputElement>('Search').value).toBe('مورد');
  expect(screen.getByLabelText<HTMLInputElement>('Draft').value).toBe('كلّم المورد');
});
