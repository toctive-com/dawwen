// SPDX-License-Identifier: AGPL-3.0-only
// The values of the design (docs/design-system.md). Screens use these names and no values of their own.
import { fontStyle, type FontStyle, type FontWeight, type Script } from './typography.js';

export interface Colors {
  /** Behind everything. */
  background: string;
  /** Cards, lists and fields. */
  surface: string;
  /** Sheets, dialogs and toasts. */
  raised: string;
  text: string;
  /** Less important text. Still readable. */
  muted: string;
  /** Only decoration: nothing may depend on seeing it. */
  border: string;
  /** The edge of something to use, such as a field. */
  control: string;
  accent: string;
  onAccent: string;
  danger: string;
  onDanger: string;
  warning: string;
  onWarning: string;
  success: string;
  onSuccess: string;
  /** The ring around what the keyboard controls. */
  focus: string;
}

export const COLORS = {
  light: {
    background: '#f6f7f7',
    surface: '#ffffff',
    raised: '#ffffff',
    text: '#17211f',
    muted: '#55625f',
    border: '#dce2e0',
    control: '#75827f',
    accent: '#0f6b62',
    onAccent: '#ffffff',
    danger: '#b42318',
    onDanger: '#ffffff',
    warning: '#8a4b08',
    onWarning: '#ffffff',
    success: '#1c6b3a',
    onSuccess: '#ffffff',
    focus: '#1d5fd1',
  },
  dark: {
    background: '#0f1514',
    surface: '#18201f',
    raised: '#222c2a',
    text: '#e9efed',
    muted: '#a3b0ad',
    border: '#2f3b39',
    control: '#7d8b88',
    accent: '#5cc9ba',
    onAccent: '#06211d',
    danger: '#ff9c92',
    onDanger: '#3b0a06',
    warning: '#f2b866',
    onWarning: '#2e1a02',
    success: '#7fd49b',
    onSuccess: '#072512',
    focus: '#8fb8ff',
  },
  lightContrast: {
    background: '#ffffff',
    surface: '#ffffff',
    raised: '#ffffff',
    text: '#000000',
    muted: '#333d3b',
    border: '#55625f',
    control: '#17211f',
    accent: '#074a43',
    onAccent: '#ffffff',
    danger: '#7f1610',
    onDanger: '#ffffff',
    warning: '#5c3003',
    onWarning: '#ffffff',
    success: '#0e4a25',
    onSuccess: '#ffffff',
    focus: '#0b3f9c',
  },
  darkContrast: {
    background: '#000000',
    surface: '#000000',
    raised: '#0f1514',
    text: '#ffffff',
    muted: '#d3dcda',
    border: '#a3b0ad',
    control: '#e9efed',
    accent: '#8be8da',
    onAccent: '#000000',
    danger: '#ffc4be',
    onDanger: '#000000',
    warning: '#ffd699',
    onWarning: '#000000',
    success: '#aceebf',
    onSuccess: '#000000',
    focus: '#bcd5ff',
  },
} as const satisfies Record<string, Colors>;

export type ThemeName = keyof typeof COLORS;

/** Steps of 4. */
export const SPACING = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32, xxxl: 48 } as const;

export const RADII = { sm: 6, md: 10, lg: 16, full: 9999 } as const;

/** For `boxShadow`, which phones and browsers both know. On a dark theme the lighter `raised` does most of the work. */
export const ELEVATION = {
  none: 'none',
  low: '0px 1px 3px rgba(0, 0, 0, 0.16)',
  high: '0px 8px 24px rgba(0, 0, 0, 0.24)',
} as const;

/** In milliseconds. */
export const MOTION = { fast: 120, normal: 200, slow: 320 } as const;

/** Without movement, things appear at once. */
export function motionDuration(speed: keyof typeof MOTION, isReduced: boolean): number {
  return isReduced ? 0 : MOTION[speed];
}

export interface TextToken {
  size: Record<Script, number>;
  weight: FontWeight;
}

/** Arabic letters look smaller than Latin ones of the same size. */
export const TEXT = {
  caption: { size: { arabic: 15, latin: 13 }, weight: 'regular' },
  label: { size: { arabic: 16, latin: 15 }, weight: 'medium' },
  body: { size: { arabic: 17, latin: 16 }, weight: 'regular' },
  heading: { size: { arabic: 20, latin: 19 }, weight: 'semibold' },
  title: { size: { arabic: 26, latin: 25 }, weight: 'bold' },
  display: { size: { arabic: 34, latin: 33 }, weight: 'bold' },
} as const satisfies Record<string, TextToken>;

export type TextVariant = keyof typeof TEXT;

/** `scale` is the text size the user chose in the app (`Theme.textScale`), on top of the device's. */
export function textStyle(
  variant: TextVariant,
  script: Script,
  web: boolean,
  scale = 1,
): FontStyle {
  const { size, weight } = TEXT[variant];
  return fontStyle({ script, size: Math.round(size[script] * scale), weight, web });
}
