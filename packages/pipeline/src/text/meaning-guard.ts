// SPDX-License-Identifier: AGPL-3.0-only
// The meaning guard of F2.2 Behavior 4 (T2.2-05) bound to its data: `checkMeaning` of core, the word lists, the
// spelling fold, the date lexicon and the Franco detector of `packages/i18n`, and the pre-pass with its Franco rendering
// (`prepassText`). The cleanup stage (T2.2-04) calls `meaningGuard` on every `text.cleanup` answer: on a reject it
// keeps the pre-pass text and logs `cleanup_rejected {class, token}` with the first loss.
import {
  checkMeaning,
  type MeaningGuardInput,
  type MeaningGuardWords,
  type MeaningName,
  type MeaningReplacement,
  type MeaningVerdict,
  type VocabularyTerm,
} from '@dawwen/core';
import {
  CLEANUP_FILLERS,
  ENGLISH_WORDS,
  englishForm,
  NEGATION_EXCEPTIONS,
  NEGATION_FRANCO_TOKENS,
  NEGATION_FREE_TOKENS,
  NUMBER_WORDS,
  SELF_CORRECTION_MARKERS,
  TIME_WORD_EQUIVALENTS,
} from '@dawwen/i18n';
import { egyptianDates, egyptianSpelling } from '../lexicon/egyptian.js';
import { prepassText } from './franco.js';

export const MEANING_GUARD_WORDS: MeaningGuardWords = {
  fillers: CLEANUP_FILLERS,
  numberWords: NUMBER_WORDS,
  negation: {
    free: NEGATION_FREE_TOKENS,
    franco: NEGATION_FRANCO_TOKENS,
    exceptions: NEGATION_EXCEPTIONS,
  },
  englishWords: ENGLISH_WORDS,
  correctionMarkers: SELF_CORRECTION_MARKERS,
  timeEquivalents: TIME_WORD_EQUIVALENTS,
};

export interface MeaningGuardRequest {
  readonly raw: string;
  /** The `text.cleanup` answer (`CleanupResult`): `clean` and its `replacements`. */
  readonly clean: string;
  readonly replacements: readonly MeaningReplacement[];
  /** Its `franco_spans`: for the edit report only. */
  readonly francoSpans?: MeaningGuardInput['francoSpans'];
  /** `workspaces.vocabulary` of the capture's workspace: its variants fold to the term on both sides. */
  readonly vocabulary?: readonly Pick<VocabularyTerm, 'term' | 'variants'>[];
  /**
   * The tenant's people, workspaces and projects with their aliases: their names are protected, and a Latin or Franco
   * alias renders as the name (`7assan` → حسن), so it is not an edit.
   */
  readonly names?: readonly MeaningName[];
}

const LATIN = /\p{Script=Latin}/u;
const ARABIC = /\p{Script=Arabic}/u;

/** Checks a `text.cleanup` answer against its raw text (F2.2 Behavior 4); see `checkMeaning`. */
export function meaningGuard(request: MeaningGuardRequest): MeaningVerdict {
  const vocabulary = request.vocabulary ?? [];
  const names = request.names ?? [];
  const glossary = vocabulary.flatMap(({ term, variants }) => [term, ...variants]);
  // A Latin or Franco alias of an Arabic name renders as that name, as F2.2 Behavior 2a (ii) does.
  const aliases = names.flatMap(({ name, aliases: spellings = [] }) =>
    ARABIC.test(name)
      ? spellings.filter((alias) => LATIN.test(alias)).map((alias) => ({ alias, arabic: name }))
      : [],
  );
  return checkMeaning(
    {
      raw: request.raw,
      clean: request.clean,
      replacements: request.replacements,
      ...(request.francoSpans ? { francoSpans: request.francoSpans } : {}),
      glossary: vocabulary,
      names,
    },
    {
      render: (text) => prepassText(text, { glossary, aliases }).text,
      spelling: egyptianSpelling,
      dates: egyptianDates,
      words: MEANING_GUARD_WORDS,
      isNumberForm: (token) => englishForm(token) !== undefined,
    },
  );
}
