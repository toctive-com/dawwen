// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from 'vitest';
import { createIdGenerator } from './index.js';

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
