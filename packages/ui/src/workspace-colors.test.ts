// SPDX-License-Identifier: AGPL-3.0-only
import type { WorkspaceColor } from '@dawwen/core';
import { expect, test } from 'vitest';
import { COLORS, contrast, textOn, type ThemeName, WORKSPACE_COLORS } from './index.js';
import { tokensCss } from './tokens-css.js';

const THEMES = Object.keys(COLORS) as ThemeName[];
const NAMES = Object.keys(WORKSPACE_COLORS.light) as WorkspaceColor[];
const CASES = THEMES.flatMap((theme) => NAMES.map((color) => ({ theme, color })));

test('there are 12 different colours in every theme', () => {
  for (const theme of THEMES) {
    expect(new Set(Object.values(WORKSPACE_COLORS[theme])).size).toBe(12);
  }
});

test.each(CASES)('[F0.2-AC4] "$color" is readable in "$theme"', ({ theme, color }) => {
  const value = WORKSPACE_COLORS[theme][color];
  const { background, surface, raised } = COLORS[theme];
  const least = theme.endsWith('Contrast') ? 7 : 4.5;
  for (const behind of [background, surface, raised]) {
    expect(contrast(value, behind)).toBeGreaterThanOrEqual(least);
  }
  expect(contrast(textOn(value), value)).toBeGreaterThanOrEqual(least);
});

test('text on a colour is white or black, and the CSS has it too', () => {
  expect(textOn(WORKSPACE_COLORS.light.blue)).toBe('#ffffff');
  expect(textOn(WORKSPACE_COLORS.dark.blue)).toBe('#000000');
  expect(tokensCss()).toContain(`--workspace-blue: ${WORKSPACE_COLORS.dark.blue};`);
  expect(tokensCss()).toContain('--on-workspace-blue: #000000;');
});
