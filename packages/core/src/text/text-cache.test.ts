// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { TEXT_CACHE_LIMIT, cachedByText } from './text-cache.js';

const counting = (limit?: number) => {
  const calls: string[] = [];
  const cached = cachedByText((text: string) => {
    calls.push(text);
    return { text };
  }, limit);
  return { cached, calls };
};

describe('cachedByText', () => {
  test('computes a text once and gives the same result again', () => {
    const { cached, calls } = counting();
    const first = cached('حسن');
    expect(cached('حسن')).toBe(first);
    expect(first).toEqual({ text: 'حسن' });
    expect(calls).toEqual(['حسن']);
  });

  test('keeps a text used again while many others are seen once', () => {
    const { cached, calls } = counting(4);
    cached('hot');
    for (let at = 0; at < 20; at += 1) {
      cached(`once${at}`);
      cached('hot');
    }
    expect(calls.filter((text) => text === 'hot')).toHaveLength(1);
  });

  test('forgets a text after two generations without it', () => {
    const { cached, calls } = counting(2);
    cached('a');
    cached('b');
    cached('c'); // a and b become the older generation
    cached('a'); // found in the older one: not computed
    expect(calls).toEqual(['a', 'b', 'c']);
    cached('d');
    cached('e'); // c and a older, b dropped
    cached('b');
    expect(calls).toEqual(['a', 'b', 'c', 'd', 'e', 'b']);
  });

  test('has a default limit per generation', () => {
    expect(TEXT_CACHE_LIMIT).toBeGreaterThan(0);
  });
});
