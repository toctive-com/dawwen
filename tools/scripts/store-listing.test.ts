// SPDX-License-Identifier: AGPL-3.0-only
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FIELDS, fieldProblems, listingProblems, STORE_DIR } from './store-listing.ts';

describe('store listing fields', () => {
  it('accepts a field that fits, with its final newline', () => {
    expect(fieldProblems('ar', 'name', 'دوّن: ملاحظات وخطط بصوتك\n')).toEqual([]);
    expect(fieldProblems('en', 'description', 'One.\n\nTwo.\n')).toEqual([]);
  });

  it('counts code points, so a shadda counts as a character', () => {
    // دوّن is four code points: د و ّ ن.
    expect(fieldProblems('ar', 'name', `${'دوّن'.repeat(7)}ab`)).toEqual([]);
    expect(fieldProblems('ar', 'name', 'دوّن'.repeat(8))).toEqual([
      'has 32 characters; the limit is 30',
    ]);
  });

  it('refuses empty, padded, multi-line and too long fields', () => {
    expect(fieldProblems('en', 'subtitle', '\n')).toEqual(['is empty']);
    expect(fieldProblems('en', 'subtitle', ' Speak\n')).toEqual([
      'starts or ends with white space',
    ]);
    expect(fieldProblems('en', 'promotional_text', 'One\nTwo')).toEqual(['must be one line']);
    expect(fieldProblems('en', 'short_description', 'x'.repeat(81))).toEqual([
      'has 81 characters; the limit is 80',
    ]);
  });

  it('wants Arabic text in the Arabic listing', () => {
    expect(fieldProblems('ar', 'subtitle', 'Speak Egyptian')).toEqual(['has no Arabic text']);
  });

  it('wants keywords separated by commas alone, without repeats', () => {
    expect(fieldProblems('en', 'keywords', 'notes,tasks')).toEqual([]);
    expect(fieldProblems('en', 'keywords', 'notes, tasks,,notes')).toEqual([
      'separate the keywords with commas alone',
      'repeats notes',
    ]);
  });
});

describe('store listing', () => {
  let root: string | undefined;
  afterEach(() => {
    if (root) rmSync(root, { recursive: true, force: true });
  });

  it('the Arabic and English listings of the app are complete and fit the stores', () => {
    expect(listingProblems(resolve(import.meta.dirname, '../..'))).toEqual([]);
  });

  it('names missing and unknown files', () => {
    const dir = mkdtempSync(join(tmpdir(), 'store-'));
    root = dir;
    for (const locale of ['ar', 'en']) mkdirSync(join(dir, STORE_DIR, locale), { recursive: true });
    for (const field of Object.keys(FIELDS)) {
      writeFileSync(join(dir, STORE_DIR, 'en', `${field}.txt`), 'Dawwen\n');
    }
    writeFileSync(join(dir, STORE_DIR, 'en', 'title.txt'), 'Dawwen\n');
    writeFileSync(join(dir, STORE_DIR, 'ar', 'name.txt'), 'دوّن\n');
    const problems = listingProblems(dir);
    expect(problems).toContain(
      `${STORE_DIR}/en/title.txt: not a listing field (${Object.keys(FIELDS).join(', ')})`,
    );
    expect(problems).toContain(`${STORE_DIR}/ar/description.txt: missing`);
    expect(problems.filter((p) => p.endsWith(': missing'))).toHaveLength(
      Object.keys(FIELDS).length - 1,
    );
  });
});
