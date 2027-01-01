// SPDX-License-Identifier: AGPL-3.0-only
// Which colours a component uses (docs/design-system.md). The app puts the providers at the top.
import type { ThemeChoice, WorkspaceColor } from '@dawwen/core';
import { createContext, type ReactNode, useContext, useMemo } from 'react';
import { type Colors, COLORS, type ThemeName } from './tokens.js';
import { textOn, WORKSPACE_COLORS } from './workspace-colors.js';

export interface ThemeInput {
  /** The setting of the user. */
  choice: ThemeChoice;
  /** What the device uses now. */
  isSystemDark: boolean;
  /** The device asks for stronger colours. */
  hasMoreContrast: boolean;
}

/** What the user chose in the app on top of what the device says (F0.9 Accessibility & feedback, T0.9-14). */
export interface ThemeOptions {
  /** Multiplies every text size, on top of the font scale of the device. Defaults to 1. */
  textScale?: number;
  /** `undefined`: as the device says. */
  isMotionReduced?: boolean | undefined;
}

export function themeNameOf({ choice, isSystemDark, hasMoreContrast }: ThemeInput): ThemeName {
  const isDark = choice === 'system' ? isSystemDark : choice === 'dark';
  if (hasMoreContrast) return isDark ? 'darkContrast' : 'lightContrast';
  return isDark ? 'dark' : 'light';
}

export interface Theme {
  name: ThemeName;
  isDark: boolean;
  colors: Colors;
  /** Pass it to `textStyle()`. */
  textScale: number;
  /** The choice of the user about motion; `undefined` follows the device. `useReducedMotion()` reads it. */
  isMotionReduced: boolean | undefined;
}

const ThemeContext = createContext<Theme | undefined>(undefined);
const WorkspaceColorContext = createContext<WorkspaceColor | undefined>(undefined);

export function ThemeProvider({
  children,
  textScale = 1,
  isMotionReduced,
  ...input
}: ThemeInput & ThemeOptions & { children: ReactNode }) {
  const name = themeNameOf(input);
  const theme = useMemo(
    () => ({
      name,
      isDark: name.startsWith('dark'),
      colors: COLORS[name],
      textScale,
      isMotionReduced,
    }),
    [name, textScale, isMotionReduced],
  );
  return <ThemeContext value={theme}>{children}</ThemeContext>;
}

export function useTheme(): Theme {
  const theme = useContext(ThemeContext);
  if (!theme) throw new Error('useTheme needs a ThemeProvider above it');
  return theme;
}

/** The choice of the user about motion, also outside a `ThemeProvider`, where there is none. */
export const useMotionChoice = (): boolean | undefined => useContext(ThemeContext)?.isMotionReduced;

/** Everything inside belongs to this workspace. Without a colour, it belongs to none. */
export function WorkspaceColorProvider({
  color,
  children,
}: {
  color: WorkspaceColor | undefined;
  children: ReactNode;
}) {
  return <WorkspaceColorContext value={color}>{children}</WorkspaceColorContext>;
}

/** The colour of the workspace around this place, or else the one of the app, and the text on it. */
export function useAccent(): { accent: string; onAccent: string } {
  const { name, colors } = useTheme();
  const color = useContext(WorkspaceColorContext);
  if (color === undefined) return { accent: colors.accent, onAccent: colors.onAccent };
  const accent = WORKSPACE_COLORS[name][color];
  return { accent, onAccent: textOn(accent) };
}
