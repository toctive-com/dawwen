// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { WORKSPACE_CHOICES_MAX, workspaceSwitchUiSchema } from './workspace-switch-ui.js';

const chip = (n: number, patch = {}) => ({
  workspace_id: `0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a${String(n).padStart(2, '0')}`,
  name: `كافيه ${String(n)}`,
  name_alt: null,
  kind: 'business',
  color: 'orange',
  icon: 'coffee',
  archived: false,
  ...patch,
});

describe('[T4.1-09] the ui payload of workspaces.switch', () => {
  test('choices, a switch and an unarchive offer parse; colour and icon may be missing', () => {
    expect(workspaceSwitchUiSchema.parse({ kind: 'choices', choices: [chip(1), chip(2)] })).toEqual(
      { kind: 'choices', choices: [chip(1), chip(2)] },
    );
    expect(
      workspaceSwitchUiSchema.safeParse({ kind: 'switched', workspace: chip(1, { color: null }) })
        .success,
    ).toBe(true);
    expect(
      workspaceSwitchUiSchema.safeParse({
        kind: 'unarchive_offer',
        workspace: chip(1, { icon: null, archived: true }),
      }).success,
    ).toBe(true);
  });

  test('refuses a handle for an id, an unknown colour, extra keys, no choice or too many', () => {
    const bad = [
      { kind: 'choices', choices: [chip(1, { workspace_id: 'W1' })] },
      { kind: 'choices', choices: [chip(1, { color: 'pink-ish' })] },
      { kind: 'choices', choices: [{ ...chip(1), id: 'x' }] },
      { kind: 'choices', choices: [] },
      {
        kind: 'choices',
        choices: Array.from({ length: WORKSPACE_CHOICES_MAX + 1 }, (_, n) => chip(n)),
      },
      { kind: 'menu', choices: [chip(1)] },
    ];
    for (const payload of bad)
      expect(workspaceSwitchUiSchema.safeParse(payload).success).toBe(false);
  });
});
