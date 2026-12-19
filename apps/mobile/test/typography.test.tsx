// SPDX-License-Identifier: AGPL-3.0-only
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FONT_WEIGHTS } from '@dawwen/ui';
import { renderRouter, screen } from 'expo-router/testing-library';
import config from '../app.config';

const FONTS = join(__dirname, '../public/fonts');

afterEach(() => {
  Object.assign(globalThis, { __DEV__: true });
});

test('a developer can look at the typeface, and each text gets the font of its script', async () => {
  await renderRouter('./app', { initialUrl: '/dev/typography' });
  expect(screen.getByTestId('typography')).toBeOnTheScreen();
  expect(screen.getAllByText(/^كلّم المورد/)[0]).toHaveStyle({
    fontFamily: 'IBM Plex Sans Arabic',
    writingDirection: 'rtl',
  });
  expect(screen.getAllByText(/^Call the supplier/)[0]).toHaveStyle({
    fontFamily: 'IBM Plex Sans',
    writingDirection: 'ltr',
  });
});

test('a released app does not have the page', async () => {
  Object.assign(globalThis, { __DEV__: false });
  await renderRouter('./app', { initialUrl: '/dev/typography' });
  expect(screen).toHavePathname('/');
});

test('the web app has a file for every family and weight, and no unused file', () => {
  const css = readFileSync(join(FONTS, 'fonts.css'), 'utf8');
  const faces = css.split('@font-face').slice(1);
  const found = faces.map((face) => [
    /font-family: '([^']+)'/.exec(face)?.[1],
    /font-weight: (\d+)/.exec(face)?.[1],
  ]);
  for (const weight of Object.values(FONT_WEIGHTS)) {
    expect(found).toContainEqual(['IBM Plex Sans', weight]);
    expect(found).toContainEqual(['IBM Plex Sans Arabic', weight]);
  }
  const used = [...css.matchAll(/url\('([^']+)'\)/g)].map(([, file]) => file);
  const files = readdirSync(FONTS).filter((file) => file.endsWith('.woff2'));
  expect([...used].sort()).toEqual(files.sort());
});

test('the native app has a file for every family and weight', () => {
  const plugin = config.plugins?.find((entry) => Array.isArray(entry) && entry[0] === 'expo-font');
  const { ios } = plugin?.[1] as { ios: { fonts: string[] } };
  expect(ios.fonts).toHaveLength(2 * Object.keys(FONT_WEIGHTS).length);
  for (const path of ios.fonts) expect(existsSync(join(__dirname, '..', path))).toBe(true);
});
