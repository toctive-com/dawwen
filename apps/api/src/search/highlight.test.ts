// SPDX-License-Identifier: AGPL-3.0-only
import { queryKeys } from '@dawwen/core';
import { expect, test } from 'vitest';
import { highlights, SNIPPET_LENGTH, SNIPPET_SCAN, snippet } from './highlight.js';

const marked = (text: string, ranges: readonly (readonly [number, number])[]) =>
  ranges.map(([from, to]) => text.slice(from, to));

test('[T3.5-01] the words a search finds are marked as written, in every spelling', () => {
  const title = 'أدفع فاتورة الكهرباء بتاعة المحل';
  expect(marked(title, highlights(title, queryKeys('فاتوره الكهربا')))).toEqual([
    'فاتورة',
    'الكهرباء',
  ]);
  expect(marked(title, highlights(title, queryKeys('fatoret el kahraba')))).toEqual([
    'فاتورة',
    'الكهرباء',
  ]);
  expect(marked(title, highlights(title, queryKeys('فواتير')))).toEqual(['فاتورة']);
});

test('harakat and tatweel stay in the marked word', () => {
  const title = 'المَطْعَم والمطـــعم';
  expect(marked(title, highlights(title, queryKeys('مطعم')))).toEqual(['المَطْعَم', 'والمطـــعم']);
});

test('nothing is marked without words, and words that are not searched stay unmarked', () => {
  expect(highlights('فاتورة الكهرباء', [])).toEqual([]);
  expect(highlights('فاتورة الكهرباء', queryKeys('في'))).toEqual([]);
  expect(highlights('فاتورة الكهرباء', queryKeys('الخميس'))).toEqual([]);
});

test('a snippet is the part of the body around its first hit, cut at words, with its highlights', () => {
  const body = `${'كلام كتير '.repeat(30)}وبعدين نراجع عقد الإيجار مع المحامي ${'وكلام تاني '.repeat(30)}`;
  const part = snippet(body, queryKeys('عقد الايجار'));
  expect(part).not.toBeNull();
  const { text, highlights: ranges } = part ?? { text: '', highlights: [] };
  expect(text.startsWith('…')).toBe(true);
  expect(text.endsWith('…')).toBe(true);
  expect(text.length).toBeLessThanOrEqual(SNIPPET_LENGTH + 2);
  expect(marked(text, ranges)).toEqual(['عقد', 'الإيجار']);
  // Cut at words: the first and the last word are words of the body.
  const words = text.slice(1, -1).split(' ');
  expect(body.split(' ')).toEqual(expect.arrayContaining([words[0], words.at(-1)]));
});

test('a short body is its own snippet; an empty one has none; without a hit it is the start', () => {
  expect(snippet('قبل يوم الخميس', queryKeys('الخميس'))).toEqual({
    text: 'قبل يوم الخميس',
    highlights: [[8, 14]],
  });
  expect(snippet('  ', queryKeys('الخميس'))).toBeNull();
  const long = 'كلمة '.repeat(100);
  const start = snippet(long, queryKeys('غائب'));
  expect(start?.text.startsWith('كلمة')).toBe(true);
  expect(start?.text.endsWith('…')).toBe(true);
  expect(start?.highlights).toEqual([]);
});

test('a hit after the scanned start of a long body gives the start, in bounded time', () => {
  const body = `${'كلام '.repeat(SNIPPET_SCAN / 5)} الإيجار ${'كلام '.repeat(180_000)}`;
  const started = performance.now();
  const part = snippet(body, queryKeys('الايجار'));
  expect(performance.now() - started).toBeLessThan(500);
  expect(part?.text.startsWith('كلام')).toBe(true);
  expect(part?.highlights).toEqual([]);

  const near = snippet(
    `${'كلام '.repeat(100)}الإيجار ${'كلام '.repeat(180_000)}`,
    queryKeys('الايجار'),
  );
  expect(near && marked(near.text, near.highlights)).toEqual(['الإيجار']);
});

test('a snippet cut inside a word keeps whole characters: no lone surrogate, no mark without its letter', () => {
  // No space near the cuts: the start falls on a shadda and the end inside an emoji.
  const body = `${'بّ'.repeat(100)}ب😀الإيجار${'😀'.repeat(100)}`;
  const part = snippet(body, queryKeys('الايجار'));
  const inner = part?.text.slice(1, -1) ?? '';
  expect(part?.text.startsWith('…')).toBe(true);
  expect(inner).not.toMatch(/^\p{M}/u);
  const last = inner.charCodeAt(inner.length - 1);
  expect(last >= 0xd800 && last <= 0xdbff).toBe(false);
  expect(part && marked(part.text, part.highlights)).toEqual(['الإيجار']);
  // Every code unit pairs up.
  expect([...inner].every((c) => c.length === 2 || !/[\uD800-\uDFFF]/u.test(c))).toBe(true);
});
