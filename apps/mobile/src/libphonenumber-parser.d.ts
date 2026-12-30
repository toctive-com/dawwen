// SPDX-License-Identifier: AGPL-3.0-only
// The parser of libphonenumber-js without its index (src/phone-numbers.ts). The package's `exports` do not list it, so
// Metro finds it through metro/first-route.ts and TypeScript through this declaration.
declare module 'libphonenumber-js/es6/parsePhoneNumber.js' {
  import type { CountryCode, MetadataJson, PhoneNumber } from 'libphonenumber-js';

  export default function parsePhoneNumber(
    text: string,
    defaultCountry: CountryCode | undefined,
    metadata: MetadataJson,
  ): PhoneNumber | undefined;
}
