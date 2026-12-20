// SPDX-License-Identifier: AGPL-3.0-only
// The browser's half. The other tests of the app run the half for phones.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { localeOfDevice } from '@dawwen/i18n';
import { keepLocaleChoice, onLocaleChoice, readLocaleChoice } from '../src/device-locale.ts';
import { applyThemeChoice, readThemeChoice } from '../src/device-theme.ts';

const stored = new Map<string, string>();
const dataset: Record<string, string> = {};
const page = { dataset, lang: 'ar', dir: 'rtl' };
const listeners = new Set<(event: object) => void>();
const browser = {
  document: { documentElement: page },
  navigator: { languages: ['en-US'] },
  window: {
    addEventListener: (_: string, listener: (event: object) => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: (event: object) => void) =>
      listeners.delete(listener),
  },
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
  runInNewContext(readFileSync(resolve(__dirname, '../public/first-paint.js'), 'utf8'), browser);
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

test.each([['ar'], ['ar-EG'], ['AR-eg'], ['arn'], ['en-GB'], ['fr'], []])(
  'before anyone chose, the page opens as the app does on a device in %s',
  (...languages: string[]) => {
    setGlobals({ navigator: { languages } });
    browser.navigator.languages = languages;
    openPage();
    const locale = localeOfDevice(languages);
    expect(page).toMatchObject({ lang: locale, dir: locale === 'ar' ? 'rtl' : 'ltr' });
    expect(readLocaleChoice()).toBeUndefined();
  },
);

test('the page opens in the language that was chosen', () => {
  browser.navigator.languages = ['en-US'];
  keepLocaleChoice('ar');
  openPage();
  expect(page).toMatchObject({ lang: 'ar', dir: 'rtl' });
  expect(readLocaleChoice()).toBe('ar');

  stored.set('dawwen.locale', 'fr');
  openPage();
  expect(page).toMatchObject({ lang: 'en', dir: 'ltr' });
  expect(readLocaleChoice()).toBeUndefined();
});

test('a browser without storage opens in the language of the device', () => {
  const refuse = () => {
    throw new Error('SecurityError');
  };
  setGlobals({ localStorage: { getItem: refuse, setItem: refuse } });
  expect(readLocaleChoice()).toBeUndefined();
  expect(() => keepLocaleChoice('ar')).not.toThrow();
});

test('a choice in another tab arrives here', () => {
  const heard = jest.fn();
  const stop = onLocaleChoice(heard);
  const send = (event: object) => {
    for (const listener of listeners) listener(event);
  };
  send({ key: 'dawwen.theme', newValue: 'dark' });
  send({ key: 'dawwen.locale', newValue: 'fr' });
  send({ key: 'dawwen.locale', newValue: null });
  expect(heard).not.toHaveBeenCalled();
  send({ key: 'dawwen.locale', newValue: 'en' });
  expect(heard).toHaveBeenCalledWith('en');
  stop();
  expect(listeners.size).toBe(0);
});
