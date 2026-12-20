// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { createIdGenerator, deterministicId } from './index.js';
import { sha1 } from './sha1.js';

const FORM = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

test('a UUIDv7 has the time, the version and the random bytes', () => {
  const newId = createIdGenerator({
    now: () => 0x017f22e279b0,
    randomBytes: (length) => new Uint8Array(length).fill(0xff),
  });
  expect(newId()).toBe('017f22e2-79b0-77ff-bfff-ffffffffffff');
});

test('ids are unique and sorted, also when the clock stands still or goes back', () => {
  let time = 1_000_000;
  const newId = createIdGenerator({
    now: () => time,
    randomBytes: (length) => Uint8Array.from({ length }, () => Math.random() * 256),
  });
  const ids = Array.from({ length: 10_000 }, (_, index) => {
    if (index === 6000) time -= 5000;
    return newId();
  });
  time += 10_000;
  ids.push(newId());
  expect(ids.every((id) => FORM.test(id))).toBe(true);
  expect(new Set(ids).size).toBe(ids.length);
  expect(ids.toSorted()).toEqual(ids);
});

// Calculated with Python's hashlib, around the lengths at which another block starts.
test.each([
  [0, 'da39a3ee5e6b4b0d3255bfef95601890afd80709'],
  [3, '0bd62d054d0433a6929cf436c6ce6e456a70966a'],
  [55, '630b184d5db5e0e9e71e5070fe9aff69ebed7755'],
  [56, '012a1e36ae1e32081ce185f964f7e49467887ccf'],
  [63, 'cfb8bc5eb3abf4bdc108e80104913ce8f2f1b408'],
  [64, '40320a1f5ee67c1d891fc0d43c8d8cde07c19280'],
  [119, '91be505ae52b36fae75657cc6766393b4f190d72'],
  [120, '473812adf430fcfa390be7c1e3d30e788359f9dc'],
  [1000, 'eef9efb967e98fd98cb866bf5e1abd43d1f22bb0'],
])('SHA-1 of %i bytes', (length, expected) => {
  const bytes = Uint8Array.from({ length }, (_, index) => (index * 37 + length) & 0xff);
  const hex = Array.from(sha1(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');
  expect(hex).toBe(expected);
});

describe('an id from a natural key', () => {
  const [A, B] = ['01900000-0000-7000-9000-000000000001', '01900000-0000-7000-9000-000000000002'];

  // Calculated with Python: uuid5(UUID(A), '["plans","يوم","2026-12-20"]').
  test('is the UUIDv5 of the tenant and the key', () => {
    const id = '9348ef1d-9b62-5adc-8353-26d822a75beb';
    expect(deterministicId(A, 'plans', 'يوم', '2026-12-20')).toBe(id);
    expect(deterministicId(A.toUpperCase(), 'plans', 'يوم', '2026-12-20')).toBe(id);
  });

  test('differs per tenant, table and part of the key', () => {
    const ids = [
      deterministicId(A, 't', 'a', 'b'),
      deterministicId(B, 't', 'a', 'b'),
      deterministicId(A, 'u', 'a', 'b'),
      deterministicId(A, 't', 'ab'),
      deterministicId(A, 't', 'a,b'),
    ];
    expect(new Set(ids).size).toBe(ids.length);
  });
});
