// SPDX-License-Identifier: AGPL-3.0-only
// Hermes has no Web Crypto; the phone takes `crypto.getRandomValues` from expo-crypto (src/web-crypto.native.ts).
import { getRandomValues } from 'expo-crypto';

jest.mock('expo-crypto', () => ({
  getRandomValues: jest.fn((bytes: Uint8Array) => bytes.fill(7)),
}));

/** Runs the module again, after the change of `globalThis.crypto` that a test made. */
function load() {
  jest.isolateModules(() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- must load after that change
    require('../src/web-crypto.native');
  });
}

const original = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
beforeEach(() => jest.clearAllMocks());
afterEach(() => {
  if (original) Object.defineProperty(globalThis, 'crypto', original);
});

test('a phone without Web Crypto gets the random bytes of expo-crypto', () => {
  Object.defineProperty(globalThis, 'crypto', { value: undefined, configurable: true });
  load();
  expect(globalThis.crypto.getRandomValues(new Uint8Array(2))).toEqual(new Uint8Array([7, 7]));
  expect(getRandomValues).toHaveBeenCalled();
});

test('a runtime with Web Crypto keeps its own', () => {
  const own = globalThis.crypto;
  load();
  expect(globalThis.crypto).toBe(own);
  globalThis.crypto.getRandomValues(new Uint8Array(4));
  expect(getRandomValues).not.toHaveBeenCalled();
});
