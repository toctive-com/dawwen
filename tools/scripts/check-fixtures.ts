// SPDX-License-Identifier: AGPL-3.0-only
// Fails when a test fixture contains something that looks like real personal data: Egyptian mobile
// numbers, Egyptian national IDs or email addresses outside the reserved example domains.
// Checks the paths given as arguments (the staged files in the pre-commit hook), or the whole repo.
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { listRepoFiles } from './check-spdx.ts';

const FIXTURE = /(?:^|\/)(?:fixtures|__fixtures__)\/|(?:^|\/)fixtures\.[cm]?[jt]s$/;

const separators = '[\\s().-]*';
const MOBILE = new RegExp(
  `(?<!\\d)(?:(?:\\+|00)?20${separators}(?:0${separators})?|0${separators})1${separators}[0125](?:${separators}\\d){8}(?!\\d)`,
);
/** Century digit, birth date (yymmdd), then seven digits. */
const NATIONAL_ID = /(?<!\d)[23]\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{7}(?!\d)/;
const EMAIL = /[\w.+-]+@((?:[\w-]+\.)+[a-z]{2,})/gi;
const RESERVED_DOMAIN = /(?:^|\.)(?:example\.(?:com|net|org)|example|test|invalid)$/i;

export function isFixture(path: string): boolean {
  return FIXTURE.test(path);
}

/** Returns the kinds of personal data found, never the data itself. */
export function findPersonalData(content: string): string[] {
  const text = westernDigits(content);
  const found: string[] = [];
  if (MOBILE.test(text)) found.push('Egyptian mobile number');
  if (NATIONAL_ID.test(text)) found.push('Egyptian national ID');
  if ([...text.matchAll(EMAIL)].some(([, domain = '']) => !RESERVED_DOMAIN.test(domain))) {
    found.push('email address');
  }
  return found;
}

/** Arabic-Indic and Persian digits become 0-9. */
function westernDigits(text: string): string {
  return text
    .replace(/[\u0660-\u0669]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0));
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(import.meta.dirname, '../..');
  const paths = process.argv.slice(2);
  for (const path of (paths.length > 0 ? paths : listRepoFiles(root)).filter(isFixture)) {
    for (const kind of findPersonalData(readFileSync(join(root, path), 'utf8'))) {
      console.error(`${path}: contains an ${kind}. Fixtures must be synthetic (06-quality §2.2).`);
      process.exitCode = 1;
    }
  }
}
