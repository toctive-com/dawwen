// SPDX-License-Identifier: AGPL-3.0-only
// The browser's and the desktop's store of a language not yet sent (T0.3-04). device-language.test.ts runs the phone's.
import { unsentLocaleStore } from '../src/sync/unsent-locale.ts';

const stored = new Map<string, string>();

beforeAll(() => {
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => stored.set(key, value),
      removeItem: (key: string) => stored.delete(key),
    },
  });
});

test('[T0.3-04] a browser keeps the unsent language in localStorage, per device', () => {
  const store = unsentLocaleStore('device-1');
  expect(store.read()).toBeNull();
  store.write('en');
  expect(stored).toEqual(new Map([['dawwen.unsent-device-locale.device-1', 'en']]));
  expect(unsentLocaleStore('device-2').read()).toBeNull();
  expect(store.read()).toBe('en');
  store.write(null);
  expect(stored.size).toBe(0);
});
