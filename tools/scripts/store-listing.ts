// SPDX-License-Identifier: AGPL-3.0-only
// The store listing texts of the mobile app in Arabic and English (E0 F0.7, T0.7-11), in apps/mobile/store/<locale>/.
// They fit the limits of the App Store and Google Play, so pasting them into a console never cuts one short.
//
//   pnpm check:store    the texts are complete and fit (part of `pnpm check`)
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const STORE_DIR = 'apps/mobile/store';

export const LOCALES = ['ar', 'en'] as const;

/** Each field, the store that shows it and its limit in characters. */
export const FIELDS = {
  name: { limit: 30, multiline: false, store: 'App Store and Google Play' },
  subtitle: { limit: 30, multiline: false, store: 'App Store' },
  promotional_text: { limit: 170, multiline: false, store: 'App Store' },
  keywords: { limit: 100, multiline: false, store: 'App Store' },
  short_description: { limit: 80, multiline: false, store: 'Google Play' },
  description: { limit: 4000, multiline: true, store: 'App Store and Google Play' },
} as const;

export type Field = keyof typeof FIELDS;

const ARABIC = /\p{Script=Arabic}/u;

/** What is wrong with one field of a locale, as written in its file. */
export function fieldProblems(locale: string, field: Field, raw: string): string[] {
  const { limit, multiline } = FIELDS[field];
  const text = raw.replace(/\n$/, '');
  const problems: string[] = [];
  if (text.trim() === '') return ['is empty'];
  if (text !== text.trim()) problems.push('starts or ends with white space');
  // Characters as the stores count them: code points, so an Arabic letter with a shadda counts as two.
  const length = [...text].length;
  if (length > limit)
    problems.push(`has ${String(length)} characters; the limit is ${String(limit)}`);
  if (!multiline && text.includes('\n')) problems.push('must be one line');
  if (locale === 'ar' && !ARABIC.test(text)) problems.push('has no Arabic text');
  if (field === 'keywords') {
    const words = text.split(',');
    if (words.some((word) => word === '' || word !== word.trim())) {
      problems.push('separate the keywords with commas alone');
    }
    const duplicates = words.filter((word, index) => words.indexOf(word) !== index);
    if (duplicates.length > 0) problems.push(`repeats ${duplicates.join(', ')}`);
  }
  return problems;
}

/** Every problem of the listing under `root`: missing or unknown files and fields that do not fit. */
export function listingProblems(root: string): string[] {
  const problems: string[] = [];
  for (const locale of LOCALES) {
    const dir = join(root, STORE_DIR, locale);
    const present = existsSync(dir) ? readdirSync(dir) : [];
    for (const name of present) {
      if (!Object.hasOwn(FIELDS, name.replace(/\.txt$/, '')) || !name.endsWith('.txt')) {
        problems.push(
          `${STORE_DIR}/${locale}/${name}: not a listing field (${Object.keys(FIELDS).join(', ')})`,
        );
      }
    }
    for (const field of Object.keys(FIELDS) as Field[]) {
      const file = `${STORE_DIR}/${locale}/${field}.txt`;
      if (!present.includes(`${field}.txt`)) {
        problems.push(`${file}: missing`);
        continue;
      }
      for (const problem of fieldProblems(locale, field, readFileSync(join(root, file), 'utf8'))) {
        problems.push(`${file}: ${problem}`);
      }
    }
  }
  return problems;
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  for (const problem of listingProblems(resolve(import.meta.dirname, '../..'))) {
    console.error(problem);
    process.exitCode = 1;
  }
}
