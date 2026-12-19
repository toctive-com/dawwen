// SPDX-License-Identifier: AGPL-3.0-only
/* eslint-disable @typescript-eslint/no-require-imports -- only `require` can load a module on a condition and before the next line */
import { type IntlPart, missingIntl } from '@dawwen/i18n';

const LOAD: Record<IntlPart, () => void> = {
  getCanonicalLocales: () => {
    require('@formatjs/intl-getcanonicallocales/polyfill-force.js');
  },
  Locale: () => {
    require('@formatjs/intl-locale/polyfill-force.js');
  },
  PluralRules: () => {
    require('@formatjs/intl-pluralrules/polyfill-force.js');
    require('@formatjs/intl-pluralrules/locale-data/ar.js');
    require('@formatjs/intl-pluralrules/locale-data/en.js');
  },
  NumberFormat: () => {
    require('@formatjs/intl-numberformat/polyfill-force.js');
    require('@formatjs/intl-numberformat/locale-data/ar-EG.js');
    require('@formatjs/intl-numberformat/locale-data/en.js');
  },
  ListFormat: () => {
    require('@formatjs/intl-listformat/polyfill-force.js');
    require('@formatjs/intl-listformat/locale-data/ar-EG.js');
    require('@formatjs/intl-listformat/locale-data/en.js');
  },
  DateTimeFormat: () => {
    require('@formatjs/intl-datetimeformat/polyfill-force.js');
    require('@formatjs/intl-datetimeformat/locale-data/ar-EG.js');
    require('@formatjs/intl-datetimeformat/locale-data/en.js');
    require('@formatjs/intl-datetimeformat/add-all-tz.js');
  },
};

// `missingIntl` gives the order: each replacement needs the ones before it.
for (const part of missingIntl()) LOAD[part]();
