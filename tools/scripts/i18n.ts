// SPDX-License-Identifier: AGPL-3.0-only
// Checks packages/i18n/catalogs and generates the typed module that the code imports. With --check it fails on drift.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  isDateElement,
  isNumberElement,
  isPluralElement,
  isPoundElement,
  isSelectElement,
  isTagElement,
  isTimeElement,
  isLiteralElement,
  type MessageFormatElement,
  parse,
} from '@formatjs/icu-messageformat-parser';
import { listRepoFiles } from './check-spdx.ts';

const LOCALES = ['ar', 'en'] as const;
type Locale = (typeof LOCALES)[number];

/** A message, or a message with notes for the checks and the translator. */
interface Entry {
  message: string;
  /** Addresses the reader, so Arabic needs the branches m, f and other. */
  second_person?: boolean;
  /** For the translator. */
  note?: string;
}
export type Catalog = Record<string, Entry>;
export type Catalogs = Record<Locale, Catalog>;

const KEY = /^[a-z][a-z0-9_]*(?:\.[a-z0-9_]+)+$/;
const PLURALS: Record<Locale, { cardinal: string[]; ordinal: string[] }> = {
  ar: { cardinal: ['zero', 'one', 'two', 'few', 'many', 'other'], ordinal: ['other'] },
  en: { cardinal: ['one', 'other'], ordinal: ['one', 'two', 'few', 'other'] },
};

// Words that address one person. The list is a net, not a grammar: docs/i18n.md has the rule.
const YOU = [
  ['انت', 'انتي', 'عندك', 'معاك', 'ليك', 'بتاعك', 'عليك', 'نفسك'],
  ['تحب', 'تحبي', 'تقدر', 'تقدري', 'محتاج', 'محتاجة', 'اضغط', 'اضغطي', 'اكتب', 'اكتبي', 'اختار'],
  ['اختاري', 'عامل ايه', 'عاملة ايه'],
].flat();
const YOU_PATTERN = new RegExp(
  `(?<![\\p{L}\\p{M}])[وف]?(?:${YOU.join('|')})(?![\\p{L}\\p{M}])`,
  'u',
);

const plain = (text: string) =>
  text
    .normalize('NFC')
    .replace(/[\u064b-\u0652\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/\s+/g, ' ');

type Kind = 'text' | 'number' | `select:${string}`;

interface Parsed {
  args: Map<string, Set<Kind>>;
  problems: string[];
  genderBranches: string[][];
}

function inspect(message: string, locale: Locale): Parsed {
  const found: Parsed = { args: new Map(), problems: [], genderBranches: [] };
  const add = (name: string, kind: Kind) =>
    found.args.set(name, (found.args.get(name) ?? new Set()).add(kind));
  const need = (name: string, has: string[], wanted: string[]) => {
    const missing = wanted.filter((option) => !has.includes(option));
    if (missing.length > 0) found.problems.push(`{${name}} has no ${missing.join(', ')}`);
  };
  const visit = (elements: MessageFormatElement[]): void => {
    for (const element of elements) {
      if (isLiteralElement(element) || isPoundElement(element)) continue;
      if (isTagElement(element)) {
        found.problems.push(`<${element.value}>: tags are not supported`);
      } else if (isSelectElement(element)) {
        const options = Object.keys(element.options);
        if (element.value === 'gender') found.genderBranches.push(options);
        add(element.value, `select:${options.toSorted().join('|')}`);
        for (const option of Object.values(element.options)) visit(option.value);
      } else if (isPluralElement(element)) {
        const ordinal = element.pluralType === 'ordinal';
        need(
          element.value,
          Object.keys(element.options),
          PLURALS[locale][ordinal ? 'ordinal' : 'cardinal'],
        );
        add(element.value, 'number');
        for (const option of Object.values(element.options)) visit(option.value);
      } else if (isNumberElement(element)) add(element.value, 'number');
      else if (isDateElement(element) || isTimeElement(element)) {
        // FormatJS would use the time zone of the device or server, not the reader's.
        found.problems.push(
          `{${element.value}}: format dates and times in the code, and pass the text`,
        );
      } else add(element.value, 'text');
    }
  };
  try {
    visit(parse(message));
  } catch (error) {
    found.problems.push(`not valid ICU: ${(error as Error).message}`);
  }
  return found;
}

const argsText = ({ args }: Parsed) =>
  [...args]
    .filter(([name]) => name !== 'gender')
    .map(([name, kinds]) => `${name} (${[...kinds].filter((kind) => kind !== 'text').join()})`)
    .toSorted()
    .join(', ');

/** Every problem names its key. `source` is the code that uses the messages. */
export function checkCatalogs(catalogs: Catalogs, source?: string): string[] {
  const problems: string[] = [];
  const keys = [...new Set(LOCALES.flatMap((locale) => Object.keys(catalogs[locale])))].toSorted();
  for (const key of keys) {
    const report = (problem: string) => problems.push(`${key}: ${problem}`);
    if (!KEY.test(key)) report('a key has small letters, digits, "_" and "."');
    const parsed = LOCALES.map((locale) => {
      const entry = catalogs[locale][key];
      if (!entry) {
        report(`missing in ${locale}`);
        return undefined;
      }
      if (entry.message.trim() === '') report(`empty in ${locale}`);
      const result = inspect(entry.message, locale);
      for (const problem of result.problems) report(`${locale}: ${problem}`);
      return result;
    });
    const [ar, en] = parsed;
    if (ar && en && ar.problems.length + en.problems.length === 0 && argsText(ar) !== argsText(en))
      report(
        `different values: ar has ${argsText(ar) || 'none'}, en has ${argsText(en) || 'none'}`,
      );

    const arabic = catalogs.ar[key];
    if (arabic && ar) {
      const addresses = YOU_PATTERN.exec(plain(arabic.message))?.[0];
      if (arabic.second_person) {
        if (ar.genderBranches.length === 0) report('second_person needs {gender, select, …}');
        for (const branches of ar.genderBranches) {
          const missing = ['m', 'f', 'other'].filter((branch) => !branches.includes(branch));
          if (missing.length > 0) report(`{gender} has no ${missing.join(', ')}`);
        }
      } else if (addresses) report(`"${addresses}" addresses the reader: mark it second_person`);
      else if (ar.genderBranches.length > 0) report('uses {gender}: mark it second_person');
    }
    if (source !== undefined && !isUsed(key, source)) report('not used in the code');
  }
  return problems;
}

/** Used as a whole key, or with a computed last part: t(`errors.${code}`). */
const isUsed = (key: string, source: string) =>
  ["'", '"', '`'].some((quote) => source.includes(`${quote}${key}${quote}`)) ||
  source.includes(`\`${key.slice(0, key.lastIndexOf('.'))}.\${`);

function typeOf(kinds: Set<Kind>): string {
  const select = [...kinds].find((kind) => kind.startsWith('select:'));
  if (select) {
    const options = select.slice('select:'.length).split('|');
    // `other` catches every value that has no branch of its own.
    return options.map((option) => JSON.stringify(option)).join(' | ');
  }
  if (kinds.has('number')) return 'number';
  return 'string | number';
}

export function renderModule(catalogs: Catalogs): string {
  const keys = Object.keys(catalogs.ar).toSorted();
  const types = keys.map((key) => {
    const { args } = inspect(catalogs.ar[key]?.message ?? '', 'ar');
    const fields = [...args]
      .filter(([name]) => name !== 'gender')
      .toSorted(([a], [b]) => (a < b ? -1 : 1))
      .map(([name, kinds]) => `${JSON.stringify(name)}: ${typeOf(kinds)}`);
    return `  ${JSON.stringify(key)}: ${fields.length > 0 ? `{ ${fields.join('; ')} }` : 'undefined'};`;
  });
  const texts = LOCALES.map((locale) => {
    const lines = keys.map(
      (key) => `    ${JSON.stringify(key)}: ${JSON.stringify(catalogs[locale][key]?.message)},`,
    );
    return `  ${locale}: {\n${lines.join('\n')}\n  },`;
  });
  return [
    '// SPDX-License-Identifier: AGPL-3.0-only',
    '// Generated from catalogs/ by `pnpm i18n`. Do not edit.',
    '',
    '/** The values that each message needs. */',
    `export interface Messages {\n${types.join('\n')}\n}`,
    '',
    `export const catalogs: Record<'ar' | 'en', Record<keyof Messages, string>> = {\n${texts.join('\n')}\n};`,
    '',
  ].join('\n');
}

export function readCatalogs(dir: string): Catalogs {
  const read = (locale: Locale): Catalog =>
    Object.fromEntries(
      readdirSync(join(dir, locale))
        .filter((file) => file.endsWith('.json'))
        .flatMap((file) => {
          const entries = JSON.parse(readFileSync(join(dir, locale, file), 'utf8')) as Record<
            string,
            string | Entry
          >;
          return Object.entries(entries).map(([key, entry]) => [
            `${file.slice(0, -'.json'.length)}.${key}`,
            typeof entry === 'string' ? { message: entry } : entry,
          ]);
        }),
    );
  return { ar: read('ar'), en: read('en') };
}

function main(check: boolean): void {
  const root = resolve(import.meta.dirname, '../..');
  const catalogs = readCatalogs(join(root, 'packages/i18n/catalogs'));
  const source = listRepoFiles(root)
    .filter((path) => /^(?:apps|packages)\/.*\.tsx?$/.test(path))
    .filter((path) => !/\.(?:test|gen)\.tsx?$/.test(path) && existsSync(join(root, path)))
    .map((path) => readFileSync(join(root, path), 'utf8'))
    .join('\n');
  const problems = checkCatalogs(catalogs, source);
  for (const problem of problems) console.error(problem);
  if (problems.length > 0) {
    process.exitCode = 1;
    return;
  }
  const target = join(root, 'packages/i18n/src/catalogs.gen.ts');
  const expected = renderModule(catalogs);
  if (existsSync(target) && readFileSync(target, 'utf8') === expected) return;
  if (check) {
    console.error('packages/i18n/src/catalogs.gen.ts is out of date. Run `pnpm i18n`.');
    process.exitCode = 1;
  } else writeFileSync(target, expected);
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.includes('--check'));
}
