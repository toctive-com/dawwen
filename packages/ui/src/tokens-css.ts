// SPDX-License-Identifier: AGPL-3.0-only
import {
  COLORS,
  ELEVATION,
  MOTION,
  RADII,
  SPACING,
  TEXT,
  textStyle,
  type ThemeName,
} from './tokens.js';
import { textOn, WORKSPACE_COLORS } from './workspace-colors.js';

type Variables = Record<string, string>;

const kebab = (name: string) => name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

const named = (group: string, values: object, unit = ''): Variables =>
  Object.fromEntries(
    Object.entries(values).map(([name, value]) => [`--${group}-${kebab(name)}`, `${value}${unit}`]),
  );

function colors(theme: ThemeName): Variables {
  const workspace = WORKSPACE_COLORS[theme];
  const texts = Object.entries(workspace).map(([name, color]) => [name, textOn(color)] as const);
  return {
    'color-scheme': theme.startsWith('dark') ? 'dark' : 'light',
    ...named('color', COLORS[theme]),
    ...named('workspace', workspace),
    ...named('on-workspace', Object.fromEntries<string>(texts)),
  };
}

function textVariables(): Variables {
  const variables: Variables = {};
  for (const variant of Object.keys(TEXT) as (keyof typeof TEXT)[]) {
    for (const script of ['arabic', 'latin'] as const) {
      const { fontSize, fontWeight, lineHeight } = textStyle(variant, script, true);
      const name = `--text-${variant}-${script}`;
      variables[`${name}-size`] = `${fontSize}px`;
      variables[`${name}-line`] = `${lineHeight}px`;
      variables[`${name}-weight`] = fontWeight;
    }
  }
  return variables;
}

function rule(selector: string, variables: Variables, media?: string): string {
  const lines = Object.entries(variables).map(([name, value]) => `  ${name}: ${value};`);
  const css = [`${selector} {`, ...lines, '}'];
  if (media === undefined) return css.join('\n');
  return [`@media ${media} {`, ...css.map((line) => `  ${line}`), '}'].join('\n');
}

const DARK = '(prefers-color-scheme: dark)';
const MORE = '(prefers-contrast: more)';
/** `data-theme` on `<html>` is the choice of the user. Without it the system decides. */
const CHOSEN = ":root[data-theme='dark']";
const NOT_LIGHT = ":root:not([data-theme='light'])";

/** The tokens as CSS variables, such as `--color-text`. */
export function tokensCss(): string {
  const light = {
    ...colors('light'),
    ...named('space', SPACING, 'px'),
    ...named('radius', RADII, 'px'),
    ...named('elevation', ELEVATION),
    ...named('motion', MOTION, 'ms'),
    ...textVariables(),
  };
  const dark = colors('dark');
  const darkContrast = colors('darkContrast');
  const still = Object.fromEntries(
    Object.keys(named('motion', MOTION)).map((name) => [name, '0ms']),
  );
  return `${[
    rule(':root', light),
    rule(NOT_LIGHT, dark, DARK),
    rule(CHOSEN, dark),
    rule(':root', colors('lightContrast'), MORE),
    rule(NOT_LIGHT, darkContrast, `${MORE} and ${DARK}`),
    rule(CHOSEN, darkContrast, MORE),
    rule(':root', still, '(prefers-reduced-motion: reduce)'),
  ].join('\n\n')}\n`;
}
