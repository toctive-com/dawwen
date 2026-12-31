// SPDX-License-Identifier: AGPL-3.0-only
// Text that mixes Arabic and English (Unicode UAX #9). Also used on the server: a notification is ordered by the phone.

import type { BodyLine } from '@dawwen/core';

export type Direction = 'rtl' | 'ltr';

const LETTER = /\p{L}/u;
/** Extensions: the stretched line of «ـــ» belongs to several scripts. */
const RTL_LETTER = /[\p{scx=Arabic}\p{scx=Hebrew}\p{scx=Syriac}\p{scx=Thaana}\p{scx=Nko}]/u;
const LRM = '\u200E';
const RTL_MARKS = new Set(['\u200F', '\u061C']);
/** LRI, RLI and FSI start a part that is ordered for itself, and PDI ends it. */
const FSI = '\u2068';
const PDI = '\u2069';
const STARTS = new Set(['\u2066', '\u2067', FSI]);
/** They end every part that is still open. */
// eslint-disable-next-line no-control-regex -- Unicode counts these control characters as ends of a paragraph.
const NEW_PARAGRAPH = /([\n\r\u001C-\u001E\u0085\u2029]+)/;

/**
 * The direction of a text of the user, which is not always that of the interface: the one of its first letter.
 * `fallback` is for texts without letters.
 */
export function directionOfText<F extends Direction | undefined>(
  text: string,
  fallback: F,
): Direction | F {
  let depth = 0;
  for (const char of text) {
    if (NEW_PARAGRAPH.test(char)) depth = 0;
    else if (STARTS.has(char)) depth += 1;
    else if (char === PDI) depth = Math.max(0, depth - 1);
    else if (depth > 0) continue;
    else if (char === LRM) return 'ltr';
    else if (RTL_MARKS.has(char)) return 'rtl';
    else if (LETTER.test(char)) return RTL_LETTER.test(char) ? 'rtl' : 'ltr';
  }
  return fallback;
}

/**
 * The direction of each line of an item body (`bodyLines` of `@dawwen/core`), as the inline editor lays it out (E4 F4.2
 * Behavior 8, docs/spikes/bidi-editor.md): every line from its own first letter, a checklist line from its label,
 * because the `x` of `- [x] جبنة` would make it a line of English. A line without letters (`123 456`, an empty line)
 * takes `fallback`; pass `'ltr'` to match the browser and Android, which order such a line from left to right.
 */
export function lineDirections<F extends Direction | undefined>(
  lines: readonly Pick<BodyLine, 'text' | 'checklist'>[],
  fallback: F,
): (Direction | F)[] {
  return lines.map((line) =>
    directionOfText(line.text.slice(line.checklist?.labelStart ?? 0), fallback),
  );
}

/**
 * Keeps a name, title, time, amount or phone number in its own order inside another sentence. Without letters it goes
 * from left to right, so `+20 10 1234` stays as it is in Arabic. `3:30 م` goes from right to left, as it should.
 */
export function isolate(text: string): string {
  return text
    .split(NEW_PARAGRAPH)
    .map((part) => (part === '' || NEW_PARAGRAPH.test(part) ? part : isolateParagraph(part)))
    .join('');
}

/** A name with a single PDI would end our part, and one with a single start would swallow the rest of the sentence. */
function isolateParagraph(text: string): string {
  let open = 0;
  let balanced = '';
  for (const char of text) {
    if (STARTS.has(char)) open += 1;
    else if (char === PDI) {
      if (open === 0) continue;
      open -= 1;
    }
    balanced += char;
  }
  return FSI + balanced + PDI.repeat(open + 1);
}
