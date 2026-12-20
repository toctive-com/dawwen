// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from 'vitest';
import {
  type Colors,
  COLORS,
  contrast,
  MOTION,
  motionDuration,
  SPACING,
  TEXT,
  textStyle,
  type TextVariant,
} from './index.js';
import { tokensCss } from './tokens-css.js';

const BEHIND = ['background', 'surface', 'raised'] as const;
const TEXTS = ['text', 'muted', 'accent', 'danger', 'warning', 'success'] as const;
const FILLS = [
  ['onAccent', 'accent'],
  ['onDanger', 'danger'],
  ['onWarning', 'warning'],
  ['onSuccess', 'success'],
] as const;

function tooWeak(colors: Colors, pairs: (readonly [keyof Colors, keyof Colors])[], least: number) {
  return pairs
    .filter(([front, back]) => contrast(colors[front], colors[back]) < least)
    .map(([front, back]) => `${front} on ${back}`);
}

test.each(Object.entries(COLORS))('everyone can read the theme "%s"', (name, colors) => {
  const on = (fronts: readonly (keyof Colors)[]) =>
    fronts.flatMap((front) => BEHIND.map((back) => [front, back] as const));
  const isHigh = name.endsWith('Contrast');
  expect(tooWeak(colors, [...on(TEXTS), ...FILLS], isHigh ? 7 : 4.5)).toEqual([]);
  expect(tooWeak(colors, on(['control', 'focus']), isHigh ? 4.5 : 3)).toEqual([]);
});

test('contrast follows WCAG', () => {
  expect(contrast('#000000', '#FFFFFF')).toBeCloseTo(21);
  expect(contrast('#777777', '#ffffff')).toBeCloseTo(4.48, 2);
  expect(contrast('#123456', '#123456')).toBe(1);
  expect(() => contrast('red', '#ffffff')).toThrow('red');
});

test('spaces are steps of 4', () => {
  expect(Object.values(SPACING).filter((space) => space % 4 !== 0)).toEqual([]);
});

test.each(Object.keys(TEXT) as TextVariant[])('Arabic gets more room in "%s"', (variant) => {
  const arabic = textStyle(variant, 'arabic', false);
  const latin = textStyle(variant, 'latin', false);
  expect(arabic.fontSize).toBe(TEXT[variant].size.arabic);
  expect(arabic.lineHeight / arabic.fontSize).toBeGreaterThan(latin.lineHeight / latin.fontSize);
});

test('nothing moves for people who turned motion off', () => {
  expect(motionDuration('slow', true)).toBe(0);
  expect(motionDuration('slow', false)).toBe(MOTION.slow);
});

test('the CSS has a colour for every theme and no motion when it is turned off', () => {
  const css = tokensCss();
  for (const { text } of Object.values(COLORS)) expect(css).toContain(`--color-text: ${text};`);
  expect(css).toContain('--color-on-accent: #ffffff;');
  expect(css).toContain('--space-lg: 16px;');
  expect(css).toContain('--text-body-arabic-size: 17px;');
  expect(css.split('prefers-reduced-motion')[1]).toContain('--motion-slow: 0ms;');
});
