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

/** Every mark that changes the order of text: LRM, RLM, ALM, the embeddings and overrides, and the isolates. */
const BIDI_CONTROLS = /[\u200E\u200F\u061C\u202A-\u202E\u2066-\u2069]/g;

/**
 * Text without any mark that changes its order. For text that a model or someone else wrote: an override there could
 * turn a sentence around, and an isolate could close one of ours.
 */
export const stripBidiControls = (text: string): string => text.replace(BIDI_CONTROLS, '');

/** Words in Latin script joined by spaces or short punctuation ("Ahmed Ali", "e.g", "Q&A"), without a trailing one. */
const LATIN_WORD = String.raw`\p{Script=Latin}[\p{Script=Latin}\p{M}\p{Nd}]*`;
const LATIN_RUN = String.raw`${LATIN_WORD}(?:[ '’.&-]+${LATIN_WORD})*`;
/**
 * Digits with the separators of a time, a date, an amount or a range: 3:30, 1,500, 6/1, 2-3, and the Arabic decimal and
 * thousands marks (٣٫٥, ١٬٠٠٠).
 */
const DIGIT_GROUP = String.raw`\p{Nd}+(?:[:.,/\-\u066B\u066C]\p{Nd}+)*`;
/**
 * A number written in groups, as a phone or an account number is: it starts with a sign or a zero (+20 10 1234,
 * −5, 010 1234 5678), and then single spaces join its groups. Other numbers never join across a space, so «بين 3 و 4»
 * and «3 4» stay two numbers in the order of the sentence. A sign counts only where no letter or digit stands before it.
 */
const GROUPED_NUMBER = String.raw`(?<![\p{L}\p{N}])(?:[+\-\u2212](?=\p{Nd})|(?=[0\u0660\u06F0]))${DIGIT_GROUP}(?: ${DIGIT_GROUP})*`;
const DIGIT_RUN = String.raw`(?:${GROUPED_NUMBER}|${DIGIT_GROUP})[%\u066A]?`;
const RTL_WORD = String.raw`[\p{scx=Arabic}\p{scx=Hebrew}][\p{scx=Arabic}\p{scx=Hebrew}\p{M}]*`;
const RUNS: Record<Direction, RegExp> = {
  rtl: new RegExp(`${LATIN_RUN}|${DIGIT_RUN}`, 'gu'),
  ltr: new RegExp(`${RTL_WORD}(?:[ \u00A0]+${RTL_WORD})*`, 'gu'),
};

/**
 * Isolates the runs that go the other way inside a text of direction `base` (E3 F3.7 Behavior 4): Latin words and
 * digits inside Arabic, Arabic words inside English. For text whose values the code did not place itself, such as the
 * wording of a model: `isolate` is for the values the code puts in. Parts that are isolated already are kept as they
 * are, so the two can be combined.
 */
export function isolateRuns(text: string, base: Direction): string {
  const pattern = RUNS[base];
  let out = '';
  let free = '';
  let depth = 0;
  const flush = () => {
    out += free.replace(pattern, (run) => FSI + run + PDI);
    free = '';
  };
  for (const char of text) {
    if (depth === 0 && !STARTS.has(char)) {
      free += char;
      continue;
    }
    if (depth === 0) flush();
    out += char;
    if (NEW_PARAGRAPH.test(char)) depth = 0;
    else if (STARTS.has(char)) depth += 1;
    else if (char === PDI) depth -= 1;
  }
  flush();
  return out;
}
