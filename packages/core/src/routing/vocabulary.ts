// SPDX-License-Identifier: AGPL-3.0-only
// Vocabulary hits of E2 F2.6 Behavior 2: the terms of each workspace's `vocabulary` (E4 F4.1, `workspaceVocabularySchema`)
// that a capture's text contains. "المنيو" and "الشيف" in a note point to the restaurant, whatever workspace it was
// recorded in. Pure and synchronous, so the route stage (T2.6-04) and a device compute the same hits.
import { foldWords, stemWord } from '../text/search.js';
import type { VocabularyTerm } from '../workspaces.js';

/** A workspace and the terms of its vocabulary, as `workspaces.vocabulary` stores them. */
export interface VocabularyWorkspace {
  readonly id: string;
  readonly vocabulary: readonly VocabularyTerm[];
}

/** One term of a workspace found in the text: the term as the owner wrote it, not the spelling that matched. */
export interface VocabularyHit {
  readonly workspaceId: string;
  readonly term: string;
}

/** The light stems of the folded words of a text: "بالمنيو" and "المنيو" both give «منيو». */
const stemsOf = (text: string): string[] => foldWords(text).map(stemWord);

const containsRun = (haystack: readonly string[], needle: readonly string[]): boolean => {
  if (needle.length === 0 || needle.length > haystack.length) return false;
  for (let start = 0; start + needle.length <= haystack.length; start += 1) {
    if (needle.every((word, offset) => haystack[start + offset] === word)) return true;
  }
  return false;
};

/**
 * The vocabulary terms that `text` contains, one hit per term and workspace, in the order of the workspaces and of
 * their vocabularies. A term matches when the stems of its words, or of one of its variants, appear in the text as a
 * run of whole words: "المنيو" matches "غيّر المنيو" and "بالمنيو", never "المنيوهات". The same term in two
 * workspaces is a hit for each; the scorer weighs them against each other.
 */
export function matchVocabulary(
  text: string,
  workspaces: readonly VocabularyWorkspace[],
): VocabularyHit[] {
  const words = stemsOf(text);
  if (words.length === 0) return [];
  return workspaces.flatMap((workspace) =>
    workspace.vocabulary
      .filter((entry) =>
        [entry.term, ...entry.variants].some((spelling) => containsRun(words, stemsOf(spelling))),
      )
      .map((entry) => ({ workspaceId: workspace.id, term: entry.term })),
  );
}
