// SPDX-License-Identifier: AGPL-3.0-only
// The Egyptian spelling fold and date scanner bound to their data (T2.4-07): the `eg-spelling-variants` table and the
// date lexicon of `packages/i18n`, read by the code of `core` (rule 2 of 02-architecture §1 keeps the two apart).
// The extract stage uses `egyptianDates` for the deterministic trigger 2 of 03-ai §5.4.3, and the F2.2 normalizer and
// the eval metrics fold with `egyptianSpelling`; reports print both versions.
import { createDateScanner, createSpellingFold } from '@dawwen/core';
import {
  DATE_LEXICON,
  DATE_LEXICON_VERSION,
  EG_SPELLING_VARIANTS,
  EG_SPELLING_VARIANTS_VERSION,
} from '@dawwen/i18n';

export const egyptianSpelling = createSpellingFold(EG_SPELLING_VARIANTS);
export const egyptianDates = createDateScanner(DATE_LEXICON, egyptianSpelling);

/** For eval reports and logs: which table and lexicon a result was computed with. */
export const EGYPTIAN_LEXICON_VERSIONS = {
  spelling: EG_SPELLING_VARIANTS_VERSION,
  dates: DATE_LEXICON_VERSION,
} as const;
