// SPDX-License-Identifier: AGPL-3.0-only
// Highlights of a keyword search (F3.5 Behavior 3): the words of a text that a search finds, by any of their keys, as
// ranges of the text as it was written. The index keeps only keys, so the words are found again here.
import { searchKeys, type WordKeys } from '@dawwen/core';

/** `[start, end)` in UTF-16 code units of the text it belongs to. */
export type Range = [start: number, end: number];

/** A written word: letters, digits, marks and tatweel, with the apostrophe of Franco `3'`. Signs split words. */
const WRITTEN_WORD = /(?:[\p{L}\p{N}\p{M}\u0640]|(?<=[379])'(?=\p{L}))+/gu;

/** Whether a word of a text is found by a word of the search: the same folded word, stem or a sound key. */
const finds = (search: WordKeys, word: WordKeys) =>
  search.word === word.word ||
  search.stem === word.stem ||
  search.sounds.some((sound) => word.sounds.includes(sound));

/** The written words of `text` that one of `words` finds, in order, while they start before `limit`. */
function* hits(text: string, words: readonly WordKeys[], limit = Infinity): Generator<Range> {
  if (words.length === 0) return;
  for (const match of text.matchAll(WRITTEN_WORD)) {
    if (match.index >= limit) return;
    if (searchKeys(match[0]).some((keys) => words.some((word) => finds(word, keys)))) {
      yield [match.index, match.index + match[0].length];
    }
  }
}

/** The ranges of the words of `text` that one of `words` finds, in order. For short texts, such as a title. */
export const highlights = (text: string, words: readonly WordKeys[]): Range[] => [
  ...hits(text, words),
];

/** A part of a long text around its first hit, with its own highlights. */
export interface Snippet {
  text: string;
  highlights: Range[];
}

/** The length of a snippet, without its ellipses. */
export const SNIPPET_LENGTH = 160;
/**
 * Characters of a body searched for its first hit; a hit after them gives the start of the body. It bounds the work of
 * a hit, which runs after the time limit of the search, whatever the body.
 */
export const SNIPPET_SCAN = 10_000;
/** How much of the snippet comes before the first hit. */
const LEAD = 40;
const ELLIPSIS = '…';

const MARK = /\p{M}/u;
const isLowSurrogate = (code: number) => code >= 0xdc00 && code <= 0xdfff;

/**
 * A cut at `at` moved to the start of a whole character: forward (`1`, the start of a window) past a broken pair and
 * the marks of a letter left outside, or back (`-1`, its end) to before the letter whose pair or marks it would cut.
 */
function atCharacter(text: string, at: number, direction: 1 | -1): number {
  const inside = (i: number) =>
    i > 0 && i < text.length && (isLowSurrogate(text.charCodeAt(i)) || MARK.test(text[i] ?? ''));
  let cut = at;
  while (inside(cut)) cut += direction;
  return cut;
}

/**
 * The snippet of a body: the part around its first hit, else its start; null for an empty body. It starts and ends at a
 * word where it can, and an ellipsis marks a cut. Only the snippet is searched for its highlights.
 */
export function snippet(body: string, words: readonly WordKeys[]): Snippet | null {
  const text = body.trim();
  if (text === '') return null;
  const first = hits(text, words, SNIPPET_SCAN).next();
  const hit = first.done ? undefined : first.value[0];
  let start = Math.max(0, (hit ?? 0) - LEAD);
  let end = Math.min(text.length, start + SNIPPET_LENGTH);
  // Whole words: move the cuts to the nearest space inside the window.
  if (start > 0) {
    const space = text.indexOf(' ', start);
    if (space !== -1 && space < (hit ?? end)) start = space + 1;
  }
  if (end < text.length) {
    const space = text.lastIndexOf(' ', end);
    if (space > start) end = space;
  }
  // Whole characters: a cut never splits a surrogate pair, nor leaves a mark (a shadda, a haraka) without its letter.
  start = Math.min(atCharacter(text, start, 1), hit ?? text.length);
  end = Math.max(atCharacter(text, end, -1), start);
  const before = start > 0 ? ELLIPSIS : '';
  const after = end < text.length ? ELLIPSIS : '';
  return {
    text: `${before}${text.slice(start, end)}${after}`,
    highlights: highlights(text.slice(start, end), words).map(([from, to]): Range => [
      from + before.length,
      to + before.length,
    ]),
  };
}
