// SPDX-License-Identifier: AGPL-3.0-only
import { inspect } from 'node:util';
import { expect, test } from 'vitest';
import { Keyring, type Sealed } from './keyring.js';

const key = (byte: number) => Buffer.alloc(32, byte).toString('base64');
const old = new Keyring(`1:${key(1)}`);
const both = new Keyring(`2:${key(2)}, 1:${key(1)}`);
const onlyNew = new Keyring(`2:${key(2)}`);

test('opens what it sealed, and never seals the same way twice', () => {
  const value = 'مفتاح sk-123';
  const [a, b] = [old.seal(value, 'row'), old.seal(value, 'row')];
  expect(old.open(a, 'row')).toBe(value);
  expect(old.open(old.seal('', 'row'), 'row')).toBe('');
  expect(a.ciphertext.equals(b.ciphertext)).toBe(false);
  expect(a.ciphertext.includes('sk-123')).toBe(false);
});

test('the newest version seals, and older ones still open', () => {
  const sealed = old.seal('x', 'row');
  expect(both.current).toBe(2);
  expect(both.seal('x', 'row').key_version).toBe(2);
  expect(both.open(sealed, 'row')).toBe('x');
  expect(() => onlyNew.open(sealed, 'row')).toThrow('Master key version 1 is missing');
});

test('a new master key changes only the data key', () => {
  const sealed = old.seal('x', 'row');
  const rewrapped = { ...sealed, ...both.rewrap(sealed, 'row') };
  expect(rewrapped.key_version).toBe(2);
  expect(onlyNew.open(rewrapped, 'row')).toBe('x');
  expect(() => both.rewrap(sealed, 'other')).toThrow('Cannot decrypt');
});

const flip = (data: Buffer, at: number) => {
  const copy = Buffer.from(data);
  copy[at] = (copy[at] ?? 0) ^ 1;
  return copy;
};
test.each<[string, (sealed: Sealed) => Sealed, string]>([
  ['another row', (sealed) => sealed, 'other'],
  ['another master key', (sealed) => ({ ...sealed, key_version: 2 }), 'row'],
  ['a changed value', (s) => ({ ...s, ciphertext: flip(s.ciphertext, 28) }), 'row'],
  ['a changed IV', (s) => ({ ...s, ciphertext: flip(s.ciphertext, 0) }), 'row'],
  ['a changed tag', (s) => ({ ...s, ciphertext: flip(s.ciphertext, 12) }), 'row'],
  ['a changed data key', (s) => ({ ...s, dek_wrapped: flip(s.dek_wrapped, 40) }), 'row'],
  ['a cut value', (s) => ({ ...s, ciphertext: s.ciphertext.subarray(0, 20) }), 'row'],
  ['no value', (s) => ({ ...s, ciphertext: Buffer.alloc(0) }), 'row'],
])('does not open %s', (_, change, context) => {
  expect(() => both.open(change(old.seal('x', 'row')), context)).toThrow('Cannot decrypt');
});

test.each([
  '',
  key(1),
  `0:${key(1)}`,
  `v1:${key(1)}`,
  `1:${key(1)},`,
  `1:${Buffer.alloc(16, 1).toString('base64')}`,
  `1:${key(1)},1:${key(2)}`,
  `1:${key(1)},2:${key(1)}`,
])('refuses the setting %j without repeating it', (text) => {
  const error = (() => {
    try {
      return new Keyring(text);
    } catch (e) {
      return String(e);
    }
  })();
  expect(error).toMatch(/^SecretError: /);
  expect(error).not.toContain(key(1));
});

test('logging the keys does not show them', () => {
  const shown = inspect(both, { showHidden: true, depth: 9 }) + JSON.stringify(both);
  expect(shown).not.toContain(key(1));
  expect(shown).not.toMatch(/Buffer|Map/);
});
