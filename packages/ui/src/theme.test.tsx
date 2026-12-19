// SPDX-License-Identifier: AGPL-3.0-only
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import {
  COLORS,
  themeNameOf,
  ThemeProvider,
  useAccent,
  useTheme,
  WORKSPACE_COLORS,
  WorkspaceColorProvider,
} from './index.js';

test.each([
  ['system', false, false, 'light'],
  ['system', true, false, 'dark'],
  ['light', true, false, 'light'],
  ['dark', false, false, 'dark'],
  ['system', true, true, 'darkContrast'],
  ['light', true, true, 'lightContrast'],
] as const)(
  'with the setting %s, a dark device %s and more contrast %s, the theme is %s',
  (choice, isSystemDark, hasMoreContrast, name) => {
    expect(themeNameOf({ choice, isSystemDark, hasMoreContrast })).toBe(name);
  },
);

function Probe() {
  const { name, isDark, colors } = useTheme();
  return JSON.stringify({ name, isDark, text: colors.text, ...useAccent() });
}

const read = (children: ReactNode): unknown => {
  const html = renderToStaticMarkup(
    <ThemeProvider choice="dark" isSystemDark={false} hasMoreContrast={false}>
      {children}
    </ThemeProvider>,
  );
  return JSON.parse(html.replaceAll('&quot;', '"'));
};

test('a component gets the colours of the theme and of its workspace', () => {
  const { text, accent, onAccent } = COLORS.dark;
  expect(read(<Probe />)).toEqual({ name: 'dark', isDark: true, text, accent, onAccent });
  const inWorkspace = (
    <WorkspaceColorProvider color="blue">
      <Probe />
    </WorkspaceColorProvider>
  );
  const blue = { accent: WORKSPACE_COLORS.dark.blue, onAccent: '#000000' };
  expect(read(inWorkspace)).toMatchObject(blue);
  const inNone = (
    <WorkspaceColorProvider color="blue">
      <WorkspaceColorProvider color={undefined}>
        <Probe />
      </WorkspaceColorProvider>
    </WorkspaceColorProvider>
  );
  expect(read(inNone)).toMatchObject({ accent, onAccent });
});

test('a component without a theme says what is missing', () => {
  expect(() => renderToStaticMarkup(<Probe />)).toThrow('ThemeProvider');
});
