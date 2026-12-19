// SPDX-License-Identifier: AGPL-3.0-only
import { createI18n, type I18n, type I18nOptions } from './translate.js';

/** Made-up languages for development: text that stays normal did not come from the catalogs. */
export const PSEUDO_LOCALES = ['en-XA', 'ar-XB'] as const;

export type PseudoLocale = (typeof PSEUDO_LOCALES)[number];

const PLAIN = 'AaCcDdEeGgHhIiKkLlNnOoRrSsTtUuYyZz';
const ACCENTED = 'ÅåÇçÐðÉéĜĝĤĥÎîĶķĻļÑñÖöŔŕŠšŢţÛûÝýŽž';

/** `[Šåvé···]`: 40 % longer, to find text that does not fit. */
const accent = (text: string) =>
  `[${[...text].map((letter) => ACCENTED[PLAIN.indexOf(letter)] ?? letter).join('')}${'·'.repeat(Math.ceil(text.length * 0.4))}]`;

/** English shown from right to left, to find layouts that assume left to right. */
const mirror = (text: string) => `\u202e${text}\u202c`;

export function createPseudoI18n(pseudo: PseudoLocale, onProblem?: I18nOptions['onProblem']): I18n {
  const { t } = createI18n({ locale: 'en', ...(onProblem && { onProblem }) });
  const change = pseudo === 'en-XA' ? accent : mirror;
  return {
    locale: 'en',
    direction: pseudo === 'en-XA' ? 'ltr' : 'rtl',
    t: (key, ...values) => change(t(key, ...values)),
  };
}
