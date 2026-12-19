// SPDX-License-Identifier: AGPL-3.0-only
import type * as I18n from '@dawwen/i18n';

const engine = globalThis.Intl;
afterEach(() => {
  globalThis.Intl = engine;
  jest.resetModules();
});

/** Loads the app's modules on an engine that has only these parts of `Intl`. */
function loadWith(parts: Partial<typeof Intl>) {
  globalThis.Intl = parts;
  /* eslint-disable @typescript-eslint/no-require-imports -- must load after the change above */
  const i18n = require('@dawwen/i18n') as typeof I18n;
  const before = i18n.missingIntl();
  require('../src/intl-polyfills.native');
  /* eslint-enable @typescript-eslint/no-require-imports */
  return { before, after: i18n.missingIntl(), i18n };
}

test('a complete engine keeps its own Intl', () => {
  const { PluralRules } = engine;
  expect(loadWith(engine)).toMatchObject({ before: [], after: [] });
  expect(Intl.PluralRules).toBe(PluralRules);
});

test('an engine with only number and date formats, like Hermes, gets the rest', () => {
  const { NumberFormat, DateTimeFormat } = engine;
  const { before, after } = loadWith({ NumberFormat, DateTimeFormat });
  expect(before).toEqual(['getCanonicalLocales', 'Locale', 'PluralRules', 'ListFormat']);
  expect(after).toEqual([]);
  expect(Intl.NumberFormat).toBe(NumberFormat);
});

test('an engine without any Intl formats Arabic correctly', () => {
  const { before, after, i18n } = loadWith({});
  expect(before).toHaveLength(6);
  expect(after).toEqual([]);
  const message =
    '{n, plural, zero {مفيش} one {واحدة} two {حاجتين} few {# حاجات} many {# حاجة} other {# حاجة}}';
  const render = (n: number, numerals: 'latn' | 'arab') => {
    const all = { ar: { 'test.n': message }, en: {} };
    const t = i18n.createI18nFrom(all, { locale: 'ar', numerals }).t as unknown;
    return (t as (key: string, values: object) => string)('test.n', { n });
  };
  expect([0, 1, 2, 3].map((n) => render(n, 'latn'))).toEqual([
    'مفيش',
    'واحدة',
    'حاجتين',
    '3 حاجات',
  ]);
  expect(render(1500, 'latn')).toBe('1,500 حاجة');
  expect(render(1500, 'arab')).toBe('١٬٥٠٠ حاجة');
});
