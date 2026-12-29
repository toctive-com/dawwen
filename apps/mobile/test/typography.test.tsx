// SPDX-License-Identifier: AGPL-3.0-only
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FONT_WEIGHTS, fontStyle } from '@dawwen/ui';
import { renderRouter, screen } from 'expo-router/testing-library';
import config from '../app.config';

const FONTS = join(__dirname, '../public/fonts');

/** The height that the font file itself asks for, as a share of the font size. */
function naturalLineHeight(font: Buffer): number {
  const table = (tag: string) => {
    for (let record = 12; record < 12 + 16 * font.readUInt16BE(4); record += 16) {
      if (font.toString('latin1', record, record + 4) === tag) return font.readUInt32BE(record + 8);
    }
    throw new Error(`The font has no table "${tag}"`);
  };
  const hhea = table('hhea');
  const [ascender, descender, gap] = [4, 6, 8].map((at) => font.readInt16BE(hhea + at));
  return ((ascender ?? 0) - (descender ?? 0) + (gap ?? 0)) / font.readUInt16BE(table('head') + 18);
}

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
  expect(screen).toHavePathname('/today');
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

test('the native app has a file for every family and weight, and lines are high enough for it', () => {
  const plugin = config.plugins?.find((entry) => Array.isArray(entry) && entry[0] === 'expo-font');
  const { ios } = plugin?.[1] as { ios: { fonts: string[] } };
  expect(ios.fonts).toHaveLength(2 * Object.keys(FONT_WEIGHTS).length);
  for (const path of ios.fonts) {
    const file = join(__dirname, '..', path);
    expect(existsSync(file)).toBe(true);
    const script = path.includes('Arabic') ? 'arabic' : 'latin';
    const { lineHeight } = fontStyle({ script, size: 100, web: false });
    expect(lineHeight).toBeGreaterThan(100 * naturalLineHeight(readFileSync(file)));
  }
});
