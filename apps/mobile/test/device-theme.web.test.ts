// SPDX-License-Identifier: AGPL-3.0-only
// The browser's half. The other tests of the app run the half for phones.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { applyThemeChoice, readThemeChoice } from '../src/device-theme.ts';

const stored = new Map<string, string>();
const dataset: Record<string, string> = {};
const browser = {
  document: { documentElement: { dataset } },
  localStorage: {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
  },
};
const original = Object.getOwnPropertyDescriptors(globalThis);

function setGlobals(values: object): void {
  for (const [name, value] of Object.entries(values)) {
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  }
}

beforeEach(() => {
  stored.clear();
  delete dataset['theme'];
  setGlobals(browser);
});

afterAll(() => {
  for (const name of Object.keys(browser) as (keyof typeof browser)[]) {
    const before = original[name] as PropertyDescriptor | undefined;
    if (before) Object.defineProperty(globalThis, name, before);
    else Reflect.deleteProperty(globalThis, name);
  }
});

/** What the page does before the app starts. */
function openPage(): void {
  delete dataset['theme'];
  runInNewContext(readFileSync(resolve(__dirname, '../public/theme.js'), 'utf8'), browser);
}

test('the page opens in the theme that was chosen', () => {
  openPage();
  expect(dataset).toEqual({});
  expect(readThemeChoice()).toBe('system');

  applyThemeChoice('dark');
  expect(dataset).toEqual({ theme: 'dark' });
  openPage();
  expect(dataset).toEqual({ theme: 'dark' });
  expect(readThemeChoice()).toBe('dark');

  applyThemeChoice('system');
  expect(dataset).toEqual({});
  openPage();
  expect(dataset).toEqual({});
});

test('an unknown value in the storage counts as no choice', () => {
  stored.set('dawwen.theme', 'pink');
  openPage();
  expect(dataset).toEqual({});
  expect(readThemeChoice()).toBe('system');
});

test('a browser without storage still changes the theme', () => {
  const refuse = () => {
    throw new Error('SecurityError');
  };
  setGlobals({ localStorage: { getItem: refuse, setItem: refuse } });
  expect(readThemeChoice()).toBe('system');
  applyThemeChoice('light');
  expect(dataset).toEqual({ theme: 'light' });
});
