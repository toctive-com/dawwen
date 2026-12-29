// SPDX-License-Identifier: AGPL-3.0-only
import { afterEach, expect, expectTypeOf, test, vi } from 'vitest';
import {
  type ArgsOf,
  createI18n,
  createI18nFrom,
  createPseudoI18n,
  type I18nOptions,
  intlTag,
  localeOfDevice,
  missingIntl,
  supportsHijri,
  textDirection,
} from './index.js';

afterEach(() => vi.unstubAllGlobals());

const MESSAGES = {
  ar: {
    'test.items':
      '{count, plural, zero {مفيش حاجات} one {حاجة واحدة} two {حاجتين} few {# حاجات} many {# حاجة} other {# حاجة}}',
    'test.hello':
      '{gender, select, m {عامل إيه يا {name}؟} f {عاملة إيه يا {name}؟} other {إزّي يومك يا {name}؟}}',
    'test.broken': '{count, plural,',
  },
  en: {
    'test.items': '{count, plural, one {# item} other {# items}}',
    'test.hello': 'How are you, {name}?',
    'test.only_en': 'English',
    'test.broken': 'Works',
  },
};
// Outside the app's own catalogs the keys have no types.
const translate = (options: I18nOptions) =>
  createI18nFrom(MESSAGES, options).t as unknown as (key: string, values?: object) => string;

test('the languages and their direction', () => {
  expect(textDirection('ar')).toBe('rtl');
  expect(textDirection('en')).toBe('ltr');
  expect(createI18n({ locale: 'ar' })).toMatchObject({ locale: 'ar', direction: 'rtl' });
});

test.each([
  [['ar-EG', 'en-US'], 'ar'],
  [['ar'], 'ar'],
  [['AR-sa'], 'ar'],
  [['en-US', 'ar-EG'], 'en'],
  [['fr-FR'], 'en'],
  [['arn-CL'], 'en'],
  [[], 'ar'],
])('a device with %j starts in %s', (tags, locale) => {
  expect(localeOfDevice(tags)).toBe(locale);
});

test('a message comes in the language of the reader', () => {
  expect(createI18n({ locale: 'ar' }).t('app.name')).toBe('دوّن');
  expect(createI18n({ locale: 'en' }).t('app.name')).toBe('Dawwen');
  // @ts-expect-error there is no such message
  expect(createI18n({ locale: 'en' }).t('app.nam')).toBe('app.nam');
});

test.each([
  [0, 'مفيش حاجات', '0 items'],
  [1, 'حاجة واحدة', '1 item'],
  [2, 'حاجتين', '2 items'],
  [3, '3 حاجات', '3 items'],
  [11, '11 حاجة', '11 items'],
  [100, '100 حاجة', '100 items'],
  [1500, '1,500 حاجة', '1,500 items'],
])('plurals of %d', (count, ar, en) => {
  expect(translate({ locale: 'ar' })('test.items', { count })).toBe(ar);
  expect(translate({ locale: 'en' })('test.items', { count })).toBe(en);
});

test('Arabic digits only when the reader chose them', () => {
  expect(translate({ locale: 'ar', numerals: 'arab' })('test.items', { count: 11 })).toBe(
    '١١ حاجة',
  );
});

test('Arabic addresses the reader as the setting says, and neutrally without one', () => {
  const hello = (gender?: 'm' | 'f') =>
    translate({ locale: 'ar', gender })('test.hello', { name: 'منى' });
  expect(hello('m')).toBe('عامل إيه يا منى؟');
  expect(hello('f')).toBe('عاملة إيه يا منى؟');
  expect(hello()).toBe('إزّي يومك يا منى؟');
  expect(translate({ locale: 'en', gender: 'f' })('test.hello', { name: 'Mona' })).toBe(
    'How are you, Mona?',
  );
});

test('a missing or broken message falls back to the other language and is reported by key', () => {
  const onProblem = vi.fn();
  const t = translate({ locale: 'ar', onProblem });
  expect(t('test.only_en')).toBe('English');
  expect(t('test.broken')).toBe('Works');
  expect(t('test.nowhere')).toBe('test.nowhere');
  expect(t('test.items', { amount: 'private' })).toBe('test.items');
  expect(onProblem.mock.calls).toEqual([
    ['test.only_en', 'missing'],
    ['test.broken', 'invalid'],
    ['test.nowhere', 'missing'],
    ['test.nowhere', 'missing'],
    ['test.items', 'invalid'],
    ['test.items', 'invalid'],
  ]);
});

test('finds the parts of Intl that an engine lacks', () => {
  expect(missingIntl()).toEqual([]);
  expect(supportsHijri()).toBe(true);
  const { DateTimeFormat, NumberFormat } = Intl;
  vi.stubGlobal('Intl', {
    DateTimeFormat,
    // Like an engine that ignores the requested digits.
    NumberFormat: class extends NumberFormat {
      constructor() {
        super('ar-EG');
      }
    },
  });
  expect(missingIntl()).toEqual([
    'getCanonicalLocales',
    'Locale',
    'PluralRules',
    'NumberFormat',
    'ListFormat',
  ]);
  // Like a phone whose zone data predates Egypt's return to summer time (2023): Cairo is always UTC+2.
  vi.stubGlobal('Intl', {
    DateTimeFormat: class extends DateTimeFormat {
      constructor(tag?: string, options?: Intl.DateTimeFormatOptions) {
        super(tag, {
          ...options,
          timeZone: options?.timeZone === 'Africa/Cairo' ? 'Etc/GMT-2' : options?.timeZone,
        });
      }
    },
  });
  expect(missingIntl()).toContain('DateTimeFormat');
  vi.stubGlobal('Intl', undefined);
  expect(missingIntl()).toHaveLength(6);
  expect(supportsHijri()).toBe(false);
});

test('every Intl tag has explicit digits', () => {
  expect(intlTag('ar')).toBe('ar-EG-u-nu-latn');
  expect(intlTag('en', 'arab')).toBe('en-EG-u-nu-arab');
});

test('a message with values needs them, and one without takes none', () => {
  expectTypeOf<ArgsOf<undefined>>().toEqualTypeOf<[]>();
  expectTypeOf<ArgsOf<{ n: number }>>().toEqualTypeOf<[values: { n: number }]>();
});

test('pseudo-locales change every text from the catalogs', () => {
  const accented = createPseudoI18n('en-XA');
  expect(accented.direction).toBe('ltr');
  expect(accented.t('app.name')).toBe('[Ðåwwéñ···]');
  expect(accented.t('format.minutes', { count: 2 })).toBe('[2 mîñûţéš····]');
  const mirrored = createPseudoI18n('ar-XB');
  expect(mirrored.direction).toBe('rtl');
  expect(mirrored.t('app.name')).toBe('\u202eDawwen\u202c');
});
