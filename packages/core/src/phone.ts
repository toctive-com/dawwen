// SPDX-License-Identifier: AGPL-3.0-only
// A typed phone number as E.164 (E4 F4.4 Behavior 3): "010 1234 5678" → "+201012345678". The result is what
// `people.phone_e164` accepts (`phoneE164Schema`); a number that does not parse is the caller's to keep in `notes`
// with a warning (F4.4-AC2), never a guess.
import { type CountryCode, parsePhoneNumberFromString } from 'libphonenumber-js';
import { normalizeArabic } from './text/normalize.js';

/** Dawwen's users are Egyptian: a number without a country code is an Egyptian one. */
export const DEFAULT_PHONE_REGION: CountryCode = 'EG';

export type PhoneResult = { ok: true; e164: string } | { ok: false; reason: 'empty' | 'invalid' };

/**
 * Egyptian national numbers that start with 1: a mobile (10, 11, 12 or 15, then 8 digits) or a landline of the 13 or 15
 * area codes (7 digits). The small metadata of libphonenumber-js checks only lengths, so it would take "0101234567" (a
 * digit short) or "016…" (no such network); the full metadata would add ~60 kB to every client for this one rule.
 */
const EGYPTIAN_ONE = /^1(?:[0125][0-9]{8}|[35][0-9]{7})$/;

/**
 * Parses what the user typed into E.164: spaces, dashes, brackets, Arabic-Indic digits, "+20", "0020", "+2 010…" and a
 * local "01x" mobile or "02" landline all work. `region` is where a number without a country code is from.
 */
export function normalizePhone(
  typed: string,
  region: CountryCode = DEFAULT_PHONE_REGION,
): PhoneResult {
  // The fold turns Arabic-Indic and Persian digits into 0–9 and trims the text.
  const text = normalizeArabic(typed);
  if (!text) return { ok: false, reason: 'empty' };
  const parsed = parsePhoneNumberFromString(text, region);
  if (!parsed?.isValid()) return { ok: false, reason: 'invalid' };
  const e164 = parsed.number;
  const national = parsed.nationalNumber;
  if (parsed.country === 'EG' && national.startsWith('1') && !EGYPTIAN_ONE.test(national)) {
    return { ok: false, reason: 'invalid' };
  }
  return { ok: true, e164 };
}
