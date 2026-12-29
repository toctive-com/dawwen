// SPDX-License-Identifier: AGPL-3.0-only
import { intlTag } from './locale.js';

export const INTL_PARTS = [
  'getCanonicalLocales',
  'Locale',
  'PluralRules',
  'NumberFormat',
  'ListFormat',
  'DateTimeFormat',
] as const;

export type IntlPart = (typeof INTL_PARTS)[number];

/** Direction marks, which some systems add and others do not. */
const MARKS = /[\u200e\u200f\u061c]/g;

/** Each probe tries what the app uses, because an engine can have a function without its Arabic data. */
const PROBES: Record<IntlPart, () => boolean> = {
  getCanonicalLocales: () => Intl.getCanonicalLocales('ar-eg')[0] === 'ar-EG',
  Locale: () => new Intl.Locale(intlTag('ar')).language === 'ar',
  PluralRules: () => {
    const rules = new Intl.PluralRules(intlTag('ar'));
    return (
      [0, 1, 2, 3, 11, 100].map((n) => rules.select(n)).join() === 'zero,one,two,few,many,other'
    );
  },
  NumberFormat: () =>
    new Intl.NumberFormat(intlTag('ar')).format(1500) === '1,500' &&
    new Intl.NumberFormat(intlTag('ar', 'arab')).format(1500) === '١٬٥٠٠' &&
    new Intl.NumberFormat(intlTag('ar')).formatToParts(1).length === 1,
  ListFormat: () => new Intl.ListFormat(intlTag('ar')).format(['أ', 'ب']).includes('و'),
  DateTimeFormat: () => {
    const format = (tag: string) =>
      new Intl.DateTimeFormat(tag, {
        timeZone: 'Africa/Cairo',
        day: 'numeric',
        month: 'long',
        hour: 'numeric',
        hour12: true,
      })
        .formatToParts(new Date('2026-12-18T22:30:00Z'))
        .map(({ type, value }) => `${type}:${value.replace(MARKS, '')}`)
        .join();
    const arabic = format(intlTag('ar'));
    // `core/time` reads zone offsets from this formatter (F2.4 Behavior 5): the zone data must know Egypt's summer
    // time (back since 2023, so 21:00 UTC on 1 July is midnight in Cairo), and `h23` must write midnight as 0.
    const summer = new Intl.DateTimeFormat('en-US-u-ca-gregory-nu-latn', {
      timeZone: 'Africa/Cairo',
      hourCycle: 'h23',
      hour: 'numeric',
    })
      .formatToParts(new Date('2026-07-01T21:00:00Z'))
      .find(({ type }) => type === 'hour');
    return (
      ['day:19', 'month:ديسمبر', 'hour:12', 'dayPeriod:ص'].every((part) => arabic.includes(part)) &&
      format(intlTag('en')).includes('month:December') &&
      Number(summer?.value) === 0
    );
  },
};

const works = (probe: () => boolean) => {
  try {
    return probe();
  } catch {
    return false;
  }
};

/** The parts of `Intl` that this engine lacks, in the order in which their replacements must load. */
export const missingIntl = (): IntlPart[] => INTL_PARTS.filter((part) => !works(PROBES[part]));

/** FormatJS has no Hijri calendar, so without the engine's own there are no Hijri dates. */
export const supportsHijri = (): boolean =>
  works(() =>
    new Intl.DateTimeFormat(`${intlTag('ar')}-ca-islamic-umalqura`, {
      timeZone: 'Africa/Cairo',
      year: 'numeric',
    })
      .format(new Date('2026-12-18T10:00:00Z'))
      .includes('1448'),
  );
