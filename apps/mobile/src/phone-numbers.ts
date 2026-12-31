// SPDX-License-Identifier: AGPL-3.0-only
// libphonenumber-js as `normalizePhone` of @dawwen/core sees it in the web build (metro/first-route.ts): only the parser,
// with the small metadata, which is what the full index gives `parsePhoneNumberFromString` too. The index also brings
// the formatter as you type, the search in text and the rest, ~16 kB gzip that the first route never uses.
import type { CountryCode, PhoneNumber } from 'libphonenumber-js';
import parsePhoneNumber from 'libphonenumber-js/es6/parsePhoneNumber.js';
import metadata from 'libphonenumber-js/min/metadata';

export function parsePhoneNumberFromString(
  text: string,
  defaultCountry?: CountryCode,
): PhoneNumber | undefined {
  return parsePhoneNumber(text, defaultCountry, metadata);
}
