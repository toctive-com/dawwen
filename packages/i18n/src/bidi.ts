// SPDX-License-Identifier: AGPL-3.0-only
// Text that mixes Arabic and English (Unicode UAX #9). Also used on the server: a notification is ordered by the phone.

export type Direction = 'rtl' | 'ltr';

const LETTER = /\p{L}/u;
const RTL_LETTER =
  /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u;
const LRM = '\u200E';
const RTL_MARKS = new Set(['\u200F', '\u061C']);
/** LRI, RLI and FSI start a part that is ordered for itself, and PDI ends it. */
const FSI = '\u2068';
const PDI = '\u2069';
const STARTS = new Set(['\u2066', '\u2067', FSI]);
const NEW_PARAGRAPH = /[\n\r\u0085\u2029]/;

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
 * Keeps a name, title, time, amount or phone number in its own order inside another sentence. Without letters it goes
 * from left to right, so `+20 10 1234` stays as it is in Arabic. `3:30 م` goes from right to left, as it should.
 */
export function isolate(text: string): string {
  if (text === '') return '';
  let open = 0;
  let balanced = '';
  // A name with a single PDI would end our part, and one with a single start would swallow the rest of the sentence.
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
