// SPDX-License-Identifier: AGPL-3.0-only
import type { WorkspaceColor, WorkspaceIcon } from '@dawwen/core';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { WORKSPACE_ICONS } from '../src/icons/workspace-icons.js';
import { WORKSPACE_COLORS, WorkspaceColorPicker, WorkspaceIconPicker } from '../src/index.js';
import { show } from './show.js';

afterEach(cleanup);

const colorLabel = (color: WorkspaceColor) => `colour ${color}`;
const iconLabel = (icon: WorkspaceIcon) => `icon ${icon}`;
const chosen = () => screen.getByRole('radio', { checked: true }).getAttribute('aria-label');

function Look({ onColor, onIcon }: { onColor: () => void; onIcon: () => void }) {
  const [color, setColor] = useState<WorkspaceColor>('slate');
  const [icon, setIcon] = useState<WorkspaceIcon>('briefcase');
  return (
    <>
      <WorkspaceColorPicker
        label="Colour"
        value={color}
        onChange={(next) => {
          onColor();
          setColor(next);
        }}
        colorLabel={colorLabel}
      />
      <WorkspaceIconPicker
        label="Icon"
        value={icon}
        color={color}
        onChange={(next) => {
          onIcon();
          setIcon(next);
        }}
        iconLabel={iconLabel}
      />
    </>
  );
}

test('[F4.1-AC7] every colour and icon is a named choice, so the colour is never the only signal', () => {
  show(<Look onColor={vi.fn()} onIcon={vi.fn()} />);
  const colors = screen.getByRole('radiogroup', { name: 'Colour' });
  const icons = screen.getByRole('radiogroup', { name: 'Icon' });
  expect(
    [...colors.querySelectorAll('[role="radio"]')].map((r) => r.getAttribute('aria-label')),
  ).toEqual((Object.keys(WORKSPACE_COLORS.light) as WorkspaceColor[]).map(colorLabel));
  expect(
    [...icons.querySelectorAll('[role="radio"]')].map((r) => r.getAttribute('aria-label')),
  ).toEqual((Object.keys(WORKSPACE_ICONS) as WorkspaceIcon[]).map(iconLabel));
});

test('a press chooses a colour and an icon; a press on the chosen one does nothing', () => {
  const onColor = vi.fn();
  const onIcon = vi.fn();
  show(<Look onColor={onColor} onIcon={onIcon} />);
  fireEvent.click(screen.getByRole('radio', { name: 'colour orange' }));
  fireEvent.click(screen.getByRole('radio', { name: 'colour orange' }));
  fireEvent.click(screen.getByRole('radio', { name: 'icon utensils' }));
  expect(onColor).toHaveBeenCalledTimes(1);
  expect(onIcon).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('radio', { name: 'colour orange' }).getAttribute('aria-checked')).toBe(
    'true',
  );
  expect(screen.getByRole('radio', { name: 'icon utensils' }).getAttribute('aria-checked')).toBe(
    'true',
  );
});

test.each([
  ['ltr', 'ArrowRight'],
  ['rtl', 'ArrowLeft'],
] as const)('arrows move along the colours as they look (%s)', (direction, next) => {
  show(
    <WorkspaceColorPicker label="Colour" value="red" onChange={vi.fn()} colorLabel={colorLabel} />,
    direction,
  );
  const radios = screen.getAllByRole('radio');
  expect(radios.filter((radio) => radio.tabIndex === 0)).toHaveLength(1);
  screen.getByRole('radio', { name: 'colour red' }).focus();
  fireEvent.keyDown(document.activeElement!, { key: next });
  expect(document.activeElement?.getAttribute('aria-label')).toBe('colour orange');
  expect(chosen()).toBe('colour red');
});
