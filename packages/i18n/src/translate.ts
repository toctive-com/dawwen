// SPDX-License-Identifier: AGPL-3.0-only
import { createIntl, type IntlShape } from '@formatjs/intl';
import { catalogs, type Messages } from './catalogs.gen.js';
import type { Direction } from './bidi.js';
import { intlTag, type Locale, type Numerals, textDirection } from './locale.js';

export type MessageKey = keyof Messages;

/** The values of a message, or no argument when it has none. */
export type ArgsOf<Values> = Values extends undefined ? [] : [values: Values];

export interface I18nOptions {
  locale: Locale;
  /** Default: Western digits in both languages (D-062). */
  numerals?: Numerals;
  /** How Arabic addresses the reader: `user_settings.address_gender`. Unset gives neutral wording. */
  gender?: 'm' | 'f' | undefined;
  /** Called when a message is missing or cannot be shown. Contains the key, never the values. */
  onProblem?: (key: string, reason: 'missing' | 'invalid') => void;
}

export interface I18n {
  locale: Locale;
  direction: Direction;
  t: <Key extends MessageKey>(key: Key, ...args: ArgsOf<Messages[Key]>) => string;
}

type Catalogs = Record<Locale, Record<string, string>>;

/** The translator for one reader. The server makes one per recipient, the app one per language setting. */
export const createI18n = (options: I18nOptions): I18n => createI18nFrom(catalogs, options);

/** For tests, which have their own messages. */
export function createI18nFrom(all: Catalogs, options: I18nOptions): I18n {
  const { locale, numerals, gender, onProblem } = options;
  const shapes = new Map<Locale, IntlShape<string>>();
  const shapeOf = (language: Locale) => {
    let shape = shapes.get(language);
    if (!shape) {
      shape = createIntl({
        locale: intlTag(language, numerals),
        messages: all[language],
        // Problems are reported by `render`, with the key only: FormatJS puts the values in its messages.
        onError: (error) => {
          throw error;
        },
      });
      shapes.set(language, shape);
    }
    return shape;
  };

  const render = (language: Locale, key: string, values: object): string | undefined => {
    if (all[language][key] === undefined) {
      onProblem?.(key, 'missing');
      return undefined;
    }
    try {
      return shapeOf(language).formatMessage({ id: key }, { ...values, gender: gender ?? 'other' });
    } catch {
      onProblem?.(key, 'invalid');
      return undefined;
    }
  };

  return {
    locale,
    direction: textDirection(locale),
    t: (key, ...[values = {}]) =>
      render(locale, key, values) ?? render(locale === 'ar' ? 'en' : 'ar', key, values) ?? key,
  };
}
