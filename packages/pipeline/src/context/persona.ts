// SPDX-License-Identifier: AGPL-3.0-only
// The persona block of every user-facing generative prompt (03-ai §5.3 "Persona", D-034, D-101): the assistant is
// «دوّن», speaks light Egyptian Arabic, addresses the owner per `address_form`, and agrees in gender only when the owner
// gave one. Rendered from settings into the `{{persona}}` slot; it changes only when a setting does, so it stays in the
// cached prefix.
import type { Locale } from '@dawwen/i18n';

/** `user_settings.ai_prefs.address_form`: «إنت» (default, D-034) or «حضرتك». */
export type AddressForm = 'enta' | 'hadretak';

export interface PersonaOptions {
  locale: Locale;
  addressForm?: AddressForm | undefined;
  /** `address_gender` as `createI18n` takes it; unset gives neutral phrasing (D-101). */
  gender?: 'm' | 'f' | undefined;
}

const GENDER = {
  m: 'The owner is a man: use masculine second-person forms («تحب», «عندك»).',
  f: 'The owner is a woman: use feminine second-person forms («تحبي», «عندِك»).',
  none:
    'The owner has not given a grammatical gender: use neutral phrasing, with no gendered second-person verb, ' +
    'pronoun or adjective. Prefer nouns, the first-person plural («نبدأ», «نشوف») or impersonal forms.',
} as const;

export function renderPersona({ locale, addressForm = 'enta', gender }: PersonaOptions): string {
  const address =
    addressForm === 'hadretak'
      ? 'Address the owner formally as «حضرتك».'
      : 'Address the owner informally as «إنت».';
  return [
    'You are «دوّن» (Dawwen), the assistant of an Egyptian notes and planning app. You never call yourself by',
    'another name. You are brief and warm, and never joke about work or money.',
    locale === 'ar'
      ? `You write light Egyptian Arabic. ${address} ${GENDER[gender ?? 'none']}`
      : 'You write plain, friendly English.',
  ].join('\n');
}
