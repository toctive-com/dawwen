// SPDX-License-Identifier: AGPL-3.0-only
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { checkCatalogs, readCatalogs, renderModule } from './i18n.ts';

type Text = string | { message: string; second_person?: boolean };
const entry = (text: Text) => (typeof text === 'string' ? { message: text } : text);
const one = (ar: Text, en: Text) => ({ ar: { 'a.key': entry(ar) }, en: { 'a.key': entry(en) } });
const marked = (message: string) => ({ message, second_person: true });

const SIX = 'zero {أ} one {أ} two {أ} few {أ} many {أ} other {أ}';

test('[F0.3-AC1] a key that exists in one language only', () => {
  const en = { 'a.key': { message: 'A' } };
  expect(checkCatalogs({ ar: {}, en })).toEqual(['a.key: missing in ar']);
  expect(checkCatalogs({ ar: en, en: {} })).toEqual(['a.key: missing in en']);
});

test('[F0.3-AC2] an Arabic plural without all six forms', () => {
  const english = '{n, plural, one {a} other {b}}';
  expect(checkCatalogs(one(`{n, plural, ${SIX}}`, english))).toEqual([]);
  expect(checkCatalogs(one(`{n, plural, ${SIX.replace('two {أ} ', '')}}`, english))).toEqual([
    'a.key: ar: {n} has no two',
  ]);
  // Also inside another choice.
  const nested = (text: string) => `{kind, select, x {${text}} other {-}}`;
  expect(checkCatalogs(one(nested('{n, plural, other {أ}}'), nested(english)))).toEqual([
    'a.key: ar: {n} has no zero, one, two, few, many',
  ]);
  expect(checkCatalogs(one(`{n, plural, ${SIX}}`, '{n, plural, other {b}}'))).toEqual([
    'a.key: en: {n} has no one',
  ]);
});

test.each([
  ['{gender, select, m {عامل إيه} other {إزّي يومك}}', 'a.key: {gender} has no f'],
  ['{gender, select, m {عامل إيه} f {عاملة إيه}}', /not valid ICU/],
  ['عامل إيه', 'a.key: second_person needs {gender, select, …}'],
])('[F0.3-AC8] marked second person: %s', (message, problem) => {
  const [found, ...more] = checkCatalogs(one(marked(message), 'Hi'));
  expect(found).toEqual(
    typeof problem === 'string' ? problem : (expect.stringMatching(problem) as string),
  );
  if (typeof problem === 'string') expect(more).toEqual([]);
});

test.each([
  'عامل إيه النهارده؟',
  'وعندك 3 حاجات',
  'إنتَ',
  'تحب تكمل؟',
  'اضغط هنا',
  'هتقدري',
  'بتحب',
  'ممكن تضغط',
  'معاكي',
  'ليكِي',
  'بتاعتك',
])('[F0.3-AC8] unmarked second person: %s', (message) => {
  expect(checkCatalogs(one(message, 'Hi'))).toEqual([
    expect.stringMatching(/^a\.key: ".+" addresses the reader: mark it second_person$/),
  ]);
});

test('words that only look like second person, and correct second person', () => {
  expect(checkCatalogs(one('انتهى التسجيل، والانترنت رجع', 'Done'))).toEqual([]);
  const message = '{gender, select, m {عندك {n}} f {عندك {n}} other {فيه {n}}}';
  expect(checkCatalogs(one(marked(message), 'You have {n}'))).toEqual([]);
  expect(checkCatalogs(one(message, '{n}'))).toEqual([expect.stringContaining('mark it')]);
});

test('values, syntax, key names and unused messages', () => {
  expect(checkCatalogs(one('{name}', '{title}'))).toEqual([
    'a.key: different values: ar has name (), en has title ()',
  ]);
  expect(checkCatalogs(one('{n}', '{n, number}'))).toHaveLength(1);
  expect(checkCatalogs(one('{n', 'n'))).toEqual([expect.stringMatching(/ar: not valid ICU/)]);
  expect(checkCatalogs(one('<b>أ</b>', 'a'))).toEqual(['a.key: ar: <b>: tags are not supported']);
  expect(checkCatalogs(one('{at, date}', '{at}'))).toEqual([
    'a.key: ar: {at}: format dates and times in the code, and pass the text',
  ]);
  expect(checkCatalogs(one(' ', 'a'))).toEqual(['a.key: empty in ar']);
  expect(checkCatalogs({ ar: { Bad: { message: 'أ' } }, en: { Bad: { message: 'a' } } })).toEqual([
    'Bad: a key has small letters, digits, "_" and "."',
  ]);
  expect(checkCatalogs(one('أ', 'a'), "t('a.keys')")).toEqual(['a.key: not used in the code']);
  expect(checkCatalogs(one('أ', 'a'), "t('a.key')")).toEqual([]);
  expect(checkCatalogs(one('أ', 'a'), 't(`a.${code}`)')).toEqual([]);
});

test('generates the type of each value', () => {
  const message = '{gender, select, other {}} {name} {n, number} {kind, select, x {} other {}}';
  const module = renderModule(one(marked(message), message));
  expect(module).toContain('"a.key": { "kind": "other" | "x"; "n": number; "name": string };');
  expect(renderModule(one('أ', 'a'))).toContain('"a.key": undefined;');
});

test('reads one file per namespace', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dawwen-i18n-'));
  for (const locale of ['ar', 'en']) {
    mkdirSync(join(dir, locale));
    writeFileSync(
      join(dir, locale, 'home.json'),
      JSON.stringify({ title: locale, hello: marked('x') }),
    );
  }
  expect(readCatalogs(dir)).toMatchObject({
    ar: { 'home.title': { message: 'ar' }, 'home.hello': { second_person: true } },
    en: { 'home.title': { message: 'en' } },
  });

  const write = (text: string) => writeFileSync(join(dir, 'ar/home.json'), text);
  for (const bad of [
    '{"title":5}',
    '{"title":{"message":"x","second_persn":true}}',
    '{"title":null}',
  ]) {
    write(bad);
    expect(() => readCatalogs(dir)).toThrow(/ar\/home\.json: .*title/s);
  }
  write('{\n  "title": "a",\n  "title": "b"\n}\n');
  expect(() => readCatalogs(dir)).toThrow('ar/home.json: "title" is there twice');
  rmSync(dir, { recursive: true });
});
