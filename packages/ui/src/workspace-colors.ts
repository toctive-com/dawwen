// SPDX-License-Identifier: AGPL-3.0-only
// The colours that tell businesses apart (F0.2). `workspaces.color` holds the name.
import type { WorkspaceColor } from '@dawwen/core';
import { contrast } from './contrast.js';
import type { ThemeName } from './tokens.js';

export const WORKSPACE_COLORS: Record<ThemeName, Record<WorkspaceColor, string>> = {
  light: {
    red: '#c42b29',
    orange: '#ab4b01',
    amber: '#8d5e05',
    lime: '#5a7003',
    green: '#017835',
    teal: '#037569',
    sky: '#067092',
    blue: '#1a62d5',
    violet: '#714dd6',
    purple: '#9d3bb8',
    pink: '#bc2c75',
    slate: '#5d6976',
  },
  dark: {
    red: '#ff8f84',
    orange: '#ed9c72',
    amber: '#d4a767',
    lime: '#a2b86b',
    green: '#79be87',
    teal: '#74bcb0',
    sky: '#6cb9da',
    blue: '#80b0fe',
    violet: '#b1a3fe',
    purple: '#dc94f2',
    pink: '#fa8cb9',
    slate: '#a6b0ba',
  },
  lightContrast: {
    red: '#95000c',
    orange: '#793300',
    amber: '#634102',
    lime: '#3e4e00',
    green: '#025424',
    teal: '#015248',
    sky: '#034e67',
    blue: '#0041a1',
    violet: '#5426b0',
    purple: '#790b93',
    pink: '#8f0153',
    slate: '#3e4955',
  },
  darkContrast: {
    red: '#fec5bd',
    orange: '#ffc7ab',
    amber: '#f9cb8a',
    lime: '#c5dc8d',
    green: '#9de3ab',
    teal: '#97e0d3',
    sky: '#8fddff',
    blue: '#b9d4ff',
    violet: '#d2cdfe',
    purple: '#f1c3ff',
    pink: '#fec2d8',
    slate: '#c9d4de',
  },
};

const ON_COLOR = ['#ffffff', '#000000'] as const;

/** White or black, whichever is easier to read on the colour. */
export function textOn(color: string): (typeof ON_COLOR)[number] {
  const [white, black] = ON_COLOR;
  return contrast(white, color) >= contrast(black, color) ? white : black;
}
