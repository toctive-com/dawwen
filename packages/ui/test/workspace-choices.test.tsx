// SPDX-License-Identifier: AGPL-3.0-only
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { WorkspaceSwitchUi } from '@dawwen/core';
import { choiceLookOf, type WorkspaceChoice, WorkspaceChoices } from '../src/index.js';
import { show } from './show.js';

afterEach(cleanup);

const CHOICES: readonly WorkspaceChoice[] = [
  {
    workspace_id: 'nour',
    name: 'كافيه النور',
    name_alt: null,
    kind: 'business',
    color: 'orange',
    icon: 'coffee',
    archived: false,
  },
  {
    workspace_id: 'zamalek',
    name: 'كافيه الزمالك',
    name_alt: null,
    kind: 'business',
    color: 'teal',
    icon: 'store',
    archived: false,
  },
  {
    workspace_id: 'old',
    name: 'كافيه المعادي',
    name_alt: null,
    kind: 'business',
    color: 'slate',
    icon: 'coffee',
    archived: true,
  },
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

test('[T4.1-09] the chips of a tool result: its ui payload shows as it is, with a default look', () => {
  // The shape of `workspaceSwitchUiSchema` of core, which parses it where the result arrives.
  const payload: WorkspaceSwitchUi = {
    kind: 'choices',
    choices: [
      {
        workspace_id: '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2b',
        name: 'شخصي',
        name_alt: 'Personal',
        kind: 'personal',
        color: null,
        icon: null,
        archived: false,
      },
      {
        workspace_id: '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2c',
        name: 'الورشة',
        name_alt: null,
        kind: 'business',
        color: null,
        icon: null,
        archived: false,
      },
    ],
  };
  if (payload.kind !== 'choices') throw new Error('choices expected');
  const onChoose = vi.fn();
  show(choices({ choices: payload.choices, onChoose }));
  fireEvent.click(screen.getByRole('button', { name: 'الورشة' }));
  expect(onChoose).toHaveBeenCalledExactlyOnceWith('0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2c');
  expect(choiceLookOf(payload.choices[0] ?? CHOICES[0]!)).toEqual({ color: 'slate', icon: 'user' });
  expect(choiceLookOf({ kind: 'business', color: null, icon: null })).toEqual({
    color: 'slate',
    icon: 'briefcase',
  });
  expect(choiceLookOf({ kind: 'business', color: 'teal', icon: 'store' })).toEqual({
    color: 'teal',
    icon: 'store',
  });
});
