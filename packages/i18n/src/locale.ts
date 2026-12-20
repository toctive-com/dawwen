// SPDX-License-Identifier: AGPL-3.0-only
import type { Direction } from './bidi.js';

/** Supported interface languages; Arabic is the default (D-007). */
export const LOCALES = ['ar', 'en'] as const;

export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = 'ar';

/** Digits in text that the app writes: 123 or ١٢٣ (D-062). */
export const NUMERALS = ['latn', 'arab'] as const;

export type Numerals = (typeof NUMERALS)[number];

export function textDirection(locale: Locale): Direction {
  return locale === 'ar' ? 'rtl' : 'ltr';
}

/** The language for a new user, from the device's language tags, most preferred first. */
export function localeOfDevice(tags: readonly string[]): Locale {
  if (tags.length === 0) return DEFAULT_LOCALE;
  return /^ar\b/i.test(tags[0] ?? '') ? 'ar' : 'en';
}

/**
 * The tag for every `Intl` call: Egyptian conventions in both languages, and always explicit digits, because the
 * default digits of `ar-EG` are the Arabic ones.
 */
export function intlTag(locale: Locale, numerals: Numerals = 'latn'): string {
  return `${locale}-EG-u-nu-${numerals}`;
}
