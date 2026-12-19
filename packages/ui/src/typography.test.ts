// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from 'vitest';
import { fontStyle, scriptOf } from './index.js';

test.each([
  ['اجتماع', 'arabic'],
  ['Meeting مع المورد', 'arabic'],
  ['٣', 'arabic'],
  ['Call the supplier', 'latin'],
  ['3ayez a3mel meeting', 'latin'],
])('"%s" uses the %s font in both languages of the interface', (text, script) => {
  expect(scriptOf(text, 'arabic')).toBe(script);
  expect(scriptOf(text, 'latin')).toBe(script);
});

test.each(['1,500', '3:30', '2026-03-15', '…', ''])(
  '[F0.2-AC7] "%s" has no letters and uses the font of the interface',
  (text) => {
    expect(scriptOf(text, 'arabic')).toBe('arabic');
    expect(scriptOf(text, 'latin')).toBe('latin');
  },
);

test('phones get one family, and browsers a list that starts with the same one', () => {
  const options = { script: 'arabic', size: 16 } as const;
  expect(fontStyle({ ...options, web: false })).toEqual({
    fontFamily: 'IBM Plex Sans Arabic',
    fontWeight: '400',
    fontSize: 16,
    lineHeight: 26,
  });
  const web = fontStyle({ ...options, weight: 'bold', web: true });
  expect(web.fontWeight).toBe('700');
  expect(web.fontFamily).toMatch(/^'IBM Plex Sans Arabic', 'IBM Plex Sans', system-ui/);
  const latin = fontStyle({ script: 'latin', size: 16, web: true });
  expect(latin.fontFamily).toMatch(/^'IBM Plex Sans', 'IBM Plex Sans Arabic', system-ui/);
});

test('Arabic is never smaller than 15, and 15 to 25 % higher than Latin', () => {
  expect(fontStyle({ script: 'arabic', size: 12, web: false }).fontSize).toBe(15);
  expect(fontStyle({ script: 'latin', size: 12, web: false }).fontSize).toBe(12);
  for (const size of [15, 16, 20, 28, 48]) {
    const arabic = fontStyle({ script: 'arabic', size, web: false }).lineHeight;
    const latin = fontStyle({ script: 'latin', size, web: false }).lineHeight;
    expect(arabic / latin).toBeGreaterThanOrEqual(1.14);
    expect(arabic / latin).toBeLessThanOrEqual(1.25);
    expect(arabic).toBeGreaterThanOrEqual(size * 1.5);
  }
});
