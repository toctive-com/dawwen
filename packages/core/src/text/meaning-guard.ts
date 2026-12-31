// SPDX-License-Identifier: AGPL-3.0-only
// The meaning guard of E2 F2.2 Behavior 4 (T2.2-05): code, not a model, decides whether a `text.cleanup` answer kept the
// meaning of the raw text. Both texts are folded first (pre-pass, Franco rendering, Arabic letter folding, the spelling
// fold, the workspace glossary to one key), so "7assan" → "حسن" or "ميتنج" → "meeting" is not an edit. Then the
// protected words are compared class by class (numbers, time words, names, glossary terms) and negation is counted
// morphologically. A protected word may disappear only through a `self_correction` replacement that leaves a word of the
// same class after a correction marker ("بكرة… لا بعد بكرة"); any other loss, or fewer negations, rejects the answer. Pure and deterministic: the words and the
// Franco renderer come in as data (`MeaningGuardDeps`), since core imports no other package (02 §1 rule 1);
// `@dawwen/pipeline` binds them (`meaningGuard`).
import type { DateScanner } from '../time/date-lexicon.js';
import { normalizeArabic } from './normalize.js';
import type { SpellingFold } from './spelling-fold.js';

/** The protected classes of Behavior 4, and the glossary terms of the "product names that look like fillers" case. */
export const PROTECTED_CLASSES = ['number', 'time', 'name', 'glossary', 'negation'] as const;
export type ProtectedClass = (typeof PROTECTED_CLASSES)[number];

/** One `replacements[]` entry of `text.cleanup` (`CleanupReplacement` of `@dawwen/ai`). */
export interface MeaningReplacement {
  readonly raw: string;
  readonly clean: string;
  readonly kind: string;
}

/** A person, workspace or project: its name and its other spellings (`entity_aliases`), Arabic, Latin or Franco. */
export interface MeaningName {
  readonly name: string;
  readonly aliases?: readonly string[];
}

/** A workspace glossary term (`VocabularyTerm`): its variants fold to the term. */
export interface MeaningGlossaryTerm {
  readonly term: string;
  readonly variants: readonly string[];
}

export interface MeaningGuardInput {
  /** The raw transcript or typed text. */
  readonly raw: string;
  /** The `clean` of the `text.cleanup` answer. */
  readonly clean: string;
  readonly replacements: readonly MeaningReplacement[];
  /**
   * The answer's `franco_spans` (`{franco, arabic}`): they explain edits in the diff report like replacements do, and
   * never a lost protected word.
   */
  readonly francoSpans?: readonly { readonly franco: string; readonly arabic: string }[];
  readonly glossary?: readonly MeaningGlossaryTerm[];
  readonly names?: readonly MeaningName[];
}

/** The word lists of `packages/i18n` the guard reads. */
export interface MeaningGuardWords {
  /** Fillers `text.cleanup` may remove (Behavior 3). */
  readonly fillers: readonly string[];
  /** Number words the spelling fold does not turn into digits («مية», «ألف», «نص»). */
  readonly numberWords: readonly string[];
  readonly negation: {
    /** Free negation tokens: «مش», «مفيش», «لا», «ولا», «محدش», … */
    readonly free: readonly string[];
    /** Franco negation tokens left in Latin letters: `msh`, `mesh`, `mafeesh`. */
    readonly franco: readonly string[];
    /** Words the circumfix patterns match that are not negated («مشمش», «معلش»). */
    readonly exceptions: readonly string[];
  };
  /** Lower-case English words: a capitalized one («Call», «Meeting») is not a name. */
  readonly englishWords: ReadonlySet<string>;
  /** Words that mark a self-correction: «لا», «قصدي», `sorry`. */
  readonly correctionMarkers: readonly string[];
  /**
   * Date-lexicon entry ids that are the same time word in another form (`weekday_sat_day` → `weekday_sat`). Every other
   * entry is its own key, so «مارس» and «ابريل», or «أسبوعين» and «الأسبوع», differ.
   */
  readonly timeEquivalents: Readonly<Record<string, string>>;
}

export interface MeaningGuardDeps {
  /**
   * The pre-pass and Franco rendering of Behavior 1 and 2a for this capture (its aliases and glossary bound), so both
   * sides are compared in Arabic script.
   */
  readonly render: (text: string) => string;
  /** The `eg-spelling-variants` fold: «بكره»/«بكرة», «تلاتة»/«3». */
  readonly spelling: SpellingFold;
  /** The F2.4 date lexicon scanner: the time words. */
  readonly dates: DateScanner;
  readonly words: MeaningGuardWords;
  /** A Latin token that is a number in an English form (`5pm`, `3rd`, `8GB`): the English guard of the detector. */
  readonly isNumberForm?: (token: string) => boolean;
}

/** A protected word of the raw text that the clean text lost. */
export interface MeaningLoss {
  readonly class: ProtectedClass;
  /** The word as written in the raw text (after the pre-pass and Franco rendering). */
  readonly token: string;
}

export interface MeaningVerdict {
  readonly accepted: boolean;
  /** Every loss, in the order of the raw text; empty when accepted. The stage logs the first (`cleanup_rejected`). */
  readonly losses: readonly MeaningLoss[];
  /** Negation markers counted in each text (the raw count leaves out self-correction markers). */
  readonly negations: { readonly raw: number; readonly clean: number };
  /**
   * Word edits that none of the allowed edits explains (a removed filler, a located replacement, punctuation). They do
   * not reject an answer, since only protected words decide; they are for the eval and logs. `undefined` when the
   * texts are too long to diff.
   */
  readonly unexplained:
    { readonly removed: readonly string[]; readonly added: readonly string[] } | undefined;
  /** Replacements whose `raw` (or `clean`) is not in its text after folding: they explain nothing. */
  readonly unlocated: readonly MeaningReplacement[];
  /**
   * `self_correction` replacements found in both texts that are not a correction the guard can trust: an empty `clean`
   * side, no marker inside the raw side, a dropped word after the marker, or no word of the same class kept. They
   * forgive nothing.
   */
  readonly untrusted: readonly MeaningReplacement[];
}

// Words.

interface Word {
  /** As in the rendered text. */
  readonly surface: string;
  /** `normalizeArabic`. */
  readonly norm: string;
  /** The spelling fold of `norm`: what two texts compare. */
  readonly key: string;
}

/**
 * A word: letters, digits and marks (tatweel included, so «الـ» is one word), the apostrophe of Franco `3'`, and the
 * `.`, `,`, `:` or `/` between two digits («2,750», «5:30», «15/3»).
 */
const WORD = /(?:[\p{L}\p{N}\p{M}]|(?<=[379])'(?=\p{L})|(?<=\p{N})[.,:/\u066B\u066C](?=\p{N}))+/gu;
const NUMERIC = /^\p{N}+(?:[.,:/]\p{N}+)*$/u;
/** The Arabic decimal and thousands separators («٢٫٥», «٢٬٧٥٠») as their Latin forms. */
const SEPARATORS: Readonly<Record<string, string>> = { '\u066B': '.', '\u066C': ',' };
/**
 * Format characters (zero-width joiners and non-joiners, direction marks, the BOM): invisible, and they would split a
 * word («م\u200Cش» is «مش»), so both texts lose them before anything else.
 */
const FORMAT = /\p{Cf}/gu;
const LATIN = /^\p{Script=Latin}/u;
const CAPITAL = /^\p{Lu}/u;
/** Clitics a word may carry in front: the article and the prepositions and conjunctions joined to it. */
const CLITICS = ['وبال', 'وال', 'بال', 'فال', 'كال', 'لل', 'ال', 'و', 'ب', 'ل', 'ف'];
/** Conjunctions a negation may carry in front: «ومش», «فماعملتش». */
const CONJUNCTIONS = ['و', 'ف'];
/** The circumfix of Behavior 4 (ii), on folded words: «ماعملتش», «مبيردش». */
const CIRCUMFIX = /^ما?\S{2,}ش$/u;
/** The Franco circumfix of Behavior 4 (iii): `ma3maltsh`, `mab3atsh`. */
const FRANCO_CIRCUMFIX = /^ma\S{2,}sh$/u;
/** Above this many word pairs the edit diff is skipped (it is a report, not a decision). */
const MAX_DIFF_CELLS = 4_000_000;

/** The word without one clitic in front, longest first, when at least `least` letters stay (a digit may stand alone). */
function withoutClitics(key: string, least = 2): string[] {
  return CLITICS.filter(
    (clitic) => key.startsWith(clitic) && key.length - clitic.length >= least,
  ).map((clitic) => key.slice(clitic.length));
}

/** The index of the first run of `needle` in `haystack`, or -1. An empty needle is not found. */
function indexOfRun(haystack: readonly string[], needle: readonly string[], from = 0): number {
  if (needle.length === 0) return -1;
  for (let start = from; start + needle.length <= haystack.length; start += 1) {
    if (needle.every((word, offset) => haystack[start + offset] === word)) return start;
  }
  return -1;
}

/** A multiset of keys, each with the surfaces it was seen as. */
type Bag = Map<string, string[]>;

function add(bag: Bag, key: string, surface: string) {
  const list = bag.get(key) ?? [];
  list.push(surface);
  bag.set(key, list);
}

const countOf = (bag: Bag, key: string) => bag.get(key)?.length ?? 0;

/** The keys `bag` has more copies of than `other`, one entry per extra copy. */
function excess(bag: Bag, other: Bag): string[] {
  return [...bag].flatMap(([key, surfaces]) =>
    Array.from({ length: Math.max(0, surfaces.length - countOf(other, key)) }, () => key),
  );
}

/** Whether every copy in `bag` is also in `other`. */
const within = (bag: Bag, other: Bag) => excess(bag, other).length === 0;

/** The index of the first run of `needle` in `haystack` that uses no word marked in `used`, or -1. */
function indexOfFreeRun(
  haystack: readonly string[],
  needle: readonly string[],
  used: readonly boolean[],
): number {
  let start = indexOfRun(haystack, needle);
  while (start >= 0 && needle.some((_, offset) => used[start + offset])) {
    start = indexOfRun(haystack, needle, start + 1);
  }
  return start;
}

/** Phrases (glossary terms, names) by key, matched longest first, with a clitic allowed on the first word. */
interface PhraseIndex {
  /** First word → phrases starting with it, longest first. */
  readonly byFirst: ReadonlyMap<string, readonly { words: readonly string[]; key: string }[]>;
}

function phraseIndex(
  phrases: readonly { forms: readonly string[]; key: string }[],
  keysOf: (text: string) => string[],
): PhraseIndex {
  const byFirst = new Map<string, { words: readonly string[]; key: string }[]>();
  for (const { forms, key } of phrases) {
    for (const form of forms) {
      const words = keysOf(form);
      const [first] = words;
      if (first === undefined) continue;
      const list = byFirst.get(first) ?? [];
      list.push({ words, key });
      byFirst.set(first, list);
    }
  }
  for (const list of byFirst.values()) list.sort((a, b) => b.words.length - a.words.length);
  return { byFirst };
}

/** The phrase that starts at `index`, and how many words it takes. */
function phraseAt(
  words: readonly Word[],
  index: number,
  phrases: PhraseIndex,
): { key: string; length: number } | undefined {
  const first = words[index]?.key;
  if (first === undefined) return undefined;
  for (const head of [first, ...withoutClitics(first)]) {
    for (const { words: phrase, key } of phrases.byFirst.get(head) ?? []) {
      const rest = phrase.slice(1);
      if (rest.every((word, offset) => words[index + 1 + offset]?.key === word)) {
        return { key, length: phrase.length };
      }
    }
  }
  return undefined;
}

// The guard.

interface Classified {
  readonly bags: Readonly<Record<Exclude<ProtectedClass, 'negation'>, Bag>>;
  /** Negation markers: their keys and surfaces, in order. */
  readonly negations: readonly Word[];
}

/** Checks a `text.cleanup` answer against its raw text (F2.2 Behavior 4). */
export function checkMeaning(input: MeaningGuardInput, deps: MeaningGuardDeps): MeaningVerdict {
  const { words: lists, spelling, dates } = deps;
  const strip = (text: string) => text.replace(FORMAT, '');
  const fold = (text: string) => spelling.word(normalizeArabic(text));
  const setOf = (list: readonly string[]) => new Set(list.map(fold));
  const fillers = setOf(lists.fillers);
  const numberWords = setOf(lists.numberWords);
  const freeNegations = setOf([...lists.negation.free, ...lists.negation.franco]);
  const exceptions = new Set(lists.negation.exceptions.map((word) => normalizeArabic(word)));
  const markers = setOf(lists.correctionMarkers);

  function wordsOf(text: string): Word[] {
    return [...deps.render(strip(text)).matchAll(WORD)].map(([surface]) => {
      const norm = normalizeArabic(surface).replace(
        /[\u066B\u066C]/gu,
        (sign) => SEPARATORS[sign] ?? sign,
      );
      return { surface, norm, key: spelling.word(norm) };
    });
  }
  const keysOf = (text: string) => wordsOf(text).map((word) => word.key);

  const glossary = phraseIndex(
    (input.glossary ?? []).map(({ term, variants }) => ({
      forms: [term, ...variants],
      key: fold(term),
    })),
    keysOf,
  );
  const names = phraseIndex(
    (input.names ?? []).map(({ name, aliases = [] }) => ({
      forms: [name, ...aliases],
      key: fold(name),
    })),
    keysOf,
  );

  const isNumber = (word: Word): string | undefined => {
    for (const key of [word.key, ...withoutClitics(word.key, 1)]) {
      if (NUMERIC.test(key) || numberWords.has(key)) return key;
    }
    return deps.isNumberForm?.(word.surface) ? word.key : undefined;
  };

  const isNegation = (word: Word): boolean =>
    [
      word.key,
      ...CONJUNCTIONS.filter((conjunction) => word.key.startsWith(conjunction)).map((conjunction) =>
        word.key.slice(conjunction.length),
      ),
    ].some((key) => {
      if (freeNegations.has(key)) return true;
      if (exceptions.has(key)) return false;
      return CIRCUMFIX.test(key) || FRANCO_CIRCUMFIX.test(key);
    });

  function classify(text: string): Classified {
    const words = wordsOf(text);
    const bags: Classified['bags'] = {
      number: new Map(),
      time: new Map(),
      name: new Map(),
      glossary: new Map(),
    };
    const negations: Word[] = [];
    for (let index = 0; index < words.length;) {
      const word = words[index] as Word;
      const term = phraseAt(words, index, glossary);
      const name = term ? undefined : phraseAt(words, index, names);
      const match = term ?? name;
      if (match) {
        const surface = words
          .slice(index, index + match.length)
          .map((part) => part.surface)
          .join(' ');
        add(term ? bags.glossary : bags.name, match.key, surface);
        index += match.length;
        continue;
      }
      index += 1;
      if (isNegation(word)) negations.push(word);
      const number = isNumber(word);
      if (number !== undefined) add(bags.number, number, word.surface);
      else if (
        LATIN.test(word.surface) &&
        CAPITAL.test(word.surface) &&
        !lists.englishWords.has(word.norm)
      ) {
        add(bags.name, word.norm, word.surface);
      }
    }
    // Time words: the scanner reads the text as written (it knows Franco forms such as `el gom3a`, so `bokra` and
    // «بكرة» are one entry). A word is keyed by its lexicon entry, and only the listed equivalents share a key
    // («يوم السبت» and «السبت»): «مارس» and «ابريل» carry the same kind of fact but are not the same date. Clock times
    // and written dates are one key each; their digits are counted as numbers.
    for (const mention of dates.findDateMentions(strip(text))) {
      for (const token of mention.tokens) {
        // A bare number is a number: the scanner reads a lone «6» as a clock time, which would differ between a
        // correction's side read alone and the same words inside the text.
        if (token.source === 'number' || NUMERIC.test(normalizeArabic(token.text))) continue;
        add(bags.time, lists.timeEquivalents[token.source] ?? token.source, token.text);
      }
    }
    return { bags, negations };
  }

  const raw = classify(input.raw);
  const clean = classify(input.clean);
  const rawKeys = keysOf(input.raw);
  const cleanKeys = keysOf(input.clean);

  // Replacements explain an edit only when both sides are found in their texts.
  const located: { replacement: MeaningReplacement; raw: string[]; clean: string[] }[] = [];
  const unlocated: MeaningReplacement[] = [];
  for (const replacement of input.replacements) {
    const sides = { raw: keysOf(replacement.raw), clean: keysOf(replacement.clean) };
    const found =
      indexOfRun(rawKeys, sides.raw) >= 0 &&
      (sides.clean.length === 0 || indexOfRun(cleanKeys, sides.clean) >= 0);
    if (found) located.push({ replacement, ...sides });
    else unlocated.push(replacement);
  }
  const spans = (input.francoSpans ?? []).flatMap(({ franco, arabic }) => {
    const sides = { raw: keysOf(franco), clean: keysOf(arabic) };
    return indexOfRun(rawKeys, sides.raw) >= 0 && indexOfRun(cleanKeys, sides.clean) >= 0
      ? [sides]
      : [];
  });

  // Behavior 4: what the clean text should hold is the raw text with each trusted self-correction applied once, at its
  // own place: its raw-side words leave and its clean-side words come in. Any other missing word is a loss, so a
  // correction never forgives a second copy of a word, nor a word it does not itself replace.
  const expected = {
    number: new Map(raw.bags.number),
    time: new Map(raw.bags.time),
    name: new Map(raw.bags.name),
    glossary: new Map(raw.bags.glossary),
  } satisfies Classified['bags'];
  const used: boolean[] = [];
  const untrusted: MeaningReplacement[] = [];
  let correctionMarkers = 0;
  for (const { replacement, raw: from } of located) {
    if (replacement.kind !== 'self_correction') continue;
    const correction = trustedCorrection(replacement, from);
    const at = correction ? indexOfFreeRun(rawKeys, from, used) : -1;
    if (!correction || at < 0) {
      untrusted.push(replacement);
      continue;
    }
    for (let offset = 0; offset < from.length; offset += 1) used[at + offset] = true;
    for (const kind of ['number', 'time', 'name', 'glossary'] as const) {
      const bag = new Map(expected[kind]);
      for (const key of [...correction.raw[kind].keys()]) {
        const left = (bag.get(key) ?? []).slice(countOf(correction.raw[kind], key));
        if (left.length > 0) bag.set(key, left);
        else bag.delete(key);
      }
      for (const [key, surfaces] of correction.clean[kind]) {
        for (const surface of surfaces) add(bag, key, surface);
      }
      expected[kind] = bag;
    }
    if (correction.negationMarker) correctionMarkers += 1;
  }

  const losses: MeaningLoss[] = [];
  for (const kind of ['number', 'time', 'name', 'glossary'] as const) {
    for (const [key, surfaces] of expected[kind]) {
      const missing = surfaces.length - countOf(clean.bags[kind], key);
      if (missing <= 0) continue;
      for (const surface of surfaces.slice(surfaces.length - missing)) {
        losses.push({ class: kind, token: surface });
      }
    }
  }

  // Negation: clean must count at least as many markers as raw, without the «لا» that marks a trusted self-correction.
  const negations = {
    raw: Math.max(0, raw.negations.length - correctionMarkers),
    clean: clean.negations.length,
  };
  if (negations.clean < negations.raw) {
    const kept = new Map<string, number>();
    for (const word of clean.negations) kept.set(word.key, (kept.get(word.key) ?? 0) + 1);
    const lost = raw.negations.filter((word) => {
      const left = kept.get(word.key) ?? 0;
      if (left > 0) kept.set(word.key, left - 1);
      return left === 0 && !markers.has(word.key);
    });
    const reported = lost.length > 0 ? lost : raw.negations.slice(-1);
    for (const word of reported) losses.push({ class: 'negation', token: word.surface });
  }

  return {
    accepted: losses.length === 0,
    losses,
    negations,
    unexplained: unexplainedEdits(rawKeys, cleanKeys, [...located, ...spans], fillers),
    unlocated,
    untrusted,
  };

  /**
   * A `self_correction` the guard trusts, with the protected words of its two sides; `undefined` otherwise. Its raw side
   * must have a marker («لا», «قصدي») with words on both sides of it, and its clean side must not be empty. Per class,
   * the words it drops must come before the marker, and when it drops any, its clean side must keep a word of that
   * class, taken from after the marker ("حسن… قصدي حسين" → "حسين"; "حسن وحسين" → "حسين" is not a correction).
   */
  function trustedCorrection(replacement: MeaningReplacement, keys: readonly string[]) {
    if (keysOf(replacement.clean).length === 0) return undefined;
    let marker = -1;
    for (let index = keys.length - 2; index >= 1 && marker < 0; index -= 1) {
      if (markers.has(keys[index] ?? '')) marker = index;
    }
    if (marker < 0) return undefined;
    const surfaces = wordsOf(replacement.raw).map((word) => word.surface);
    const before = classify(surfaces.slice(0, marker).join(' ')).bags;
    const after = classify(surfaces.slice(marker + 1).join(' ')).bags;
    const sides = { raw: classify(replacement.raw).bags, clean: classify(replacement.clean).bags };
    for (const kind of ['number', 'time', 'name', 'glossary'] as const) {
      const dropped = new Map<string, string[]>();
      for (const key of excess(sides.raw[kind], sides.clean[kind])) add(dropped, key, key);
      if (dropped.size === 0) continue;
      if (!within(dropped, before[kind])) return undefined;
      if (sides.clean[kind].size === 0 || !within(sides.clean[kind], after[kind])) return undefined;
    }
    return { ...sides, negationMarker: freeNegations.has(keys[marker] ?? '') };
  }
}

/**
 * The word diff of the folded texts (longest common subsequence), less the allowed edits: removed fillers and the words
 * of located replacements. Punctuation is not a word, so it never shows.
 */
function unexplainedEdits(
  raw: readonly string[],
  clean: readonly string[],
  located: readonly { raw: readonly string[]; clean: readonly string[] }[],
  fillers: ReadonlySet<string>,
): MeaningVerdict['unexplained'] {
  if (raw.length * clean.length > MAX_DIFF_CELLS) return undefined;
  const width = clean.length + 1;
  const table = new Uint32Array((raw.length + 1) * width);
  for (let i = raw.length - 1; i >= 0; i -= 1) {
    for (let j = clean.length - 1; j >= 0; j -= 1) {
      table[i * width + j] =
        raw[i] === clean[j]
          ? (table[(i + 1) * width + j + 1] ?? 0) + 1
          : Math.max(table[(i + 1) * width + j] ?? 0, table[i * width + j + 1] ?? 0);
    }
  }
  const removed: string[] = [];
  const added: string[] = [];
  let i = 0;
  let j = 0;
  while (i < raw.length || j < clean.length) {
    if (i < raw.length && j < clean.length && raw[i] === clean[j]) {
      i += 1;
      j += 1;
    } else if (
      j >= clean.length ||
      (i < raw.length && (table[(i + 1) * width + j] ?? 0) >= (table[i * width + j + 1] ?? 0))
    ) {
      removed.push(raw[i] as string);
      i += 1;
    } else {
      added.push(clean[j] as string);
      j += 1;
    }
  }
  const explainedRaw = new Set(located.flatMap((replacement) => replacement.raw));
  const explainedClean = new Set(located.flatMap((replacement) => replacement.clean));
  return {
    removed: removed.filter((word) => !fillers.has(word) && !explainedRaw.has(word)),
    added: added.filter((word) => !explainedClean.has(word)),
  };
}
