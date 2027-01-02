// SPDX-License-Identifier: AGPL-3.0-only
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { type WorkspaceChoice, WorkspaceChoices } from '../src/index.js';
import { show } from './show.js';

afterEach(cleanup);

const CHOICES: readonly WorkspaceChoice[] = [
  { id: 'nour', name: 'كافيه النور', color: 'orange', icon: 'coffee', archived: false },
  { id: 'zamalek', name: 'كافيه الزمالك', color: 'teal', icon: 'store', archived: false },
  { id: 'old', name: 'كافيه المعادي', color: 'slate', icon: 'coffee', archived: true },
];

const choices = (patch: Partial<Parameters<typeof WorkspaceChoices>[0]> = {}) => (
  <WorkspaceChoices
    label="أنهي واحدة؟"
    archivedLabel="مؤرشفة"
    choices={CHOICES}
    onChoose={() => undefined}
    testID="which"
    {...patch}
  />
);

test('[T4.1-09] the agent’s question shows one chip per business, named for screen readers', () => {
  show(choices());
  expect(screen.getByRole('group', { name: 'أنهي واحدة؟' })).toBeTruthy();
  expect(screen.getAllByRole('button').map((chip) => chip.getAttribute('aria-label'))).toEqual([
    'كافيه النور',
    'كافيه الزمالك',
    // An archived business says so: choosing it is the offer to bring it back (F4.1 Behavior 6).
    'كافيه المعادي · مؤرشفة',
  ]);
  expect(screen.getByText('مؤرشفة')).toBeTruthy();
});

test('[T4.1-09] a tap answers with the business chosen', () => {
  const onChoose = vi.fn();
  show(choices({ onChoose }), 'ltr');
  fireEvent.click(screen.getByRole('button', { name: 'كافيه الزمالك' }));
  expect(onChoose).toHaveBeenCalledExactlyOnceWith('zamalek');
});

test('[T4.1-09] once answered, or offline, the chips stay shown and do nothing', () => {
  const onChoose = vi.fn();
  show(choices({ onChoose, isDisabled: true }));
  const chip = screen.getByRole('button', { name: 'كافيه النور' });
  expect(chip.getAttribute('aria-disabled')).toBe('true');
  fireEvent.click(chip);
  expect(onChoose).not.toHaveBeenCalled();
});
