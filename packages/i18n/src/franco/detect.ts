// SPDX-License-Identifier: AGPL-3.0-only
// The Franco (Arabizi) detector of E2 F2.2 Behavior 2 and 03-ai §3.4: the one implementation that the pre-pass renderer
// (T2.2-12), the meaning guard (T2.2-05) and the D-065 title check (F2.3 Behavior 8a) use. Deterministic, no model.
import {
  ENGLISH_ALPHANUMERICS,
  ENGLISH_WORDS,
  type EnglishForm,
  englishForm,
  hasEnglishSuffix,
  isCodeLike,
} from './english.js';
import { FRANCO_LEXICON, type FrancoLexiconEntry } from './lexicon.js';

/**
 * The digits that stand for letters in the detector: 2 3 5 6 7 8 9 (Behavior 2), the keys of
 * `EGYPTIAN_LEXICON.francoDigits` in core without the `4` of «ش»: it is rare in Egyptian Franco and common in English
 * (`4u`, `b4`, `4x4`). i18n may import only types from core (02 §1 rule 2), so the digits are listed here.
 */
export const FRANCO_DIGIT_LETTERS = ['2', '3', '5', '6', '7', '8', '9'] as const;

const DIGIT = `[${FRANCO_DIGIT_LETTERS.join('')}]`;
/** A digit letter next to a Latin letter: `a3`, `7a`, `3'a`, `m3`. A digit between digits is a number. */
const DIGIT_LETTER = new RegExp(`\\p{Script=Latin}${DIGIT}|${DIGIT}'?\\p{Script=Latin}`, 'u');

/** Why a token got its kind: the rule of Behavior 2 that decided. */
export type FrancoRule =
  | 'glossary'
  | EnglishForm
  | 'alphanumeric'
  | 'lexicon'
  | 'dictionary'
  | 'code'
  | 'english_suffix'
  | 'digit_letter'
  | 'none';

export interface FrancoVerdict {
  /** `franco`; `english` when the English guard accepts it; `latin` for any other Latin word (a name, a typo). */
  readonly kind: 'franco' | 'english' | 'latin';
  readonly rule: FrancoRule;
  /** A weak Franco token counts toward a span but never makes one alone. Always false for other kinds. */
  readonly weak: boolean;
  /** The Arabic form of a lexicon hit, for the renderer (Behavior 2a (i)). */
  readonly arabic?: string;
}

/** A Latin-script word of the text, with its place in it (UTF-16 offsets, end exclusive). */
export interface FrancoToken extends FrancoVerdict {
  readonly text: string;
  readonly start: number;
  readonly end: number;
}

/** A Franco span (`franco_spans`): from its first Franco token to its last, English words between them included. */
export interface FrancoSpan {
  readonly start: number;
  readonly end: number;
  readonly text: string;
  /** The Latin words of the span, Franco and English. */
  readonly tokens: readonly FrancoToken[];
}

export interface FrancoDetection {
  /** Every Latin-script word of the text, in order. Arabic words, numbers and signs are not tokens. */
  readonly tokens: readonly FrancoToken[];
  readonly spans: readonly FrancoSpan[];
}

export interface FrancoOptions {
  /**
   * The workspace glossary (`workspaces.vocabulary`): terms the business uses, which are never Franco. A term of
   * several words matches those words in a row. Case is ignored.
   */
  readonly glossary?: Iterable<string>;
}

/** The ≥ 50 % rule of the span applies to runs of at most this many words. */
const SHORT_RUN = 3;
/** A digit-free lexicon spelling this short is weak (`l`, `w`, `da`). */
const WEAK_LENGTH = 2;

/** The entry of every lexicon spelling. */
const LEXICON = new Map<string, FrancoLexiconEntry>(
  FRANCO_LEXICON.flatMap((entry) => entry.forms.map((form) => [form, entry] as const)),
);

/**
 * The lexicon entry of a spelling, without case, and whether it is weak: marked weak, or digit-free and short, or an
 * English word too (the dictionary of the English guard decides between the two readings this way).
 */
export function francoLexiconEntry(
  token: string,
): (FrancoLexiconEntry & { readonly weak: boolean }) | undefined {
  const key = normalizeToken(token).toLowerCase();
  const entry = LEXICON.get(key);
  if (!entry) return undefined;
  const digitFree = !/\d/u.test(key);
  const weak =
    entry.weak === true || (digitFree && (key.length <= WEAK_LENGTH || ENGLISH_WORDS.has(key)));
  return { ...entry, weak };
}

/** Curly apostrophes as `'`, so `3’` is the `3'` of «غ». */
const normalizeToken = (token: string) => token.replace(/[\u2018\u2019\u02BC]/gu, "'");

const english = (rule: FrancoRule): FrancoVerdict => ({ kind: 'english', rule, weak: false });

/**
 * The kind of one Latin word (Behavior 2), in this order: the glossary; the English forms (clock times, ordinals,
 * units, versions, currency); the known alphanumerics; the Franco lexicon; the English dictionary; SKU-like codes; the
 * digit-letter rule with its English-suffix exception. Anything else is `latin`.
 */
export function classifyFrancoToken(token: string, options: FrancoOptions = {}): FrancoVerdict {
  return classify(normalizeToken(token), glossaryOf(options));
}

function classify(word: string, glossary: Glossary): FrancoVerdict {
  if (word.length > MAX_WORD) return { kind: 'latin', rule: 'none', weak: false };
  const lower = word.toLowerCase();
  if (glossary.single.has(lower)) return english('glossary');
  const form = englishForm(word);
  if (form) return english(form);
  if (ENGLISH_ALPHANUMERICS.has(lower)) return english('alphanumeric');
  const entry = francoLexiconEntry(word);
  if (entry) return { kind: 'franco', rule: 'lexicon', weak: entry.weak, arabic: entry.arabic };
  if (ENGLISH_WORDS.has(lower)) return english('dictionary');
  if (isCodeLike(word)) return english('code');
  if (DIGIT_LETTER.test(word)) {
    if (hasEnglishSuffix(word)) return english('english_suffix');
    return { kind: 'franco', rule: 'digit_letter', weak: false };
  }
  return { kind: 'latin', rule: 'none', weak: false };
}

/** Whether one word is Franco after the English guard. */
export const isFrancoToken = (token: string, options?: FrancoOptions): boolean =>
  classifyFrancoToken(token, options).kind === 'franco';

interface Glossary {
  /** Terms of one word. */
  readonly single: ReadonlySet<string>;
  /** Terms of several words, as their words. */
  readonly multi: readonly (readonly string[])[];
}

function glossaryOf({ glossary = [] }: FrancoOptions): Glossary {
  const single = new Set<string>();
  const multi: string[][] = [];
  for (const term of glossary) {
    const words = term.toLowerCase().split(/\s+/u).filter(Boolean);
    if (words.length === 1) single.add(words[0] ?? '');
    else if (words.length > 1) multi.push(words);
  }
  return { single, multi };
}

/** A run of text without spaces. */
const CHUNK = /\S+/gu;
/** A letter or a digit: the characters a word is made of. */
const WORD_CHARACTER = /^[\p{L}\p{N}]$/u;
/** Currency signs that stay in front of a word (`$5`). */
const CURRENCY_SIGNS = new Set(['$', '€', '£']);
/** Digits whose apostrophe is a letter (`3'` «غ», `7'` «خ», `9'` «ض»). */
const APOSTROPHE_DIGITS = new Set(['3', '7', '9']);
/**
 * A chunk longer than this is not a word: a link, a hash, a pasted code. Egyptian words in Franco are far shorter (the
 * longest lexicon spelling has 13 characters), so no Franco is lost, and every pattern runs on short input only.
 */
const MAX_WORD = 64;
/** A sign that ends a sentence, and so a run of Latin words. */
const SENTENCE_END = /[.!?؟;؛…]/u;
const ARABIC_LETTER = /(?=\p{L})\p{Script=Arabic}/u;
const LATIN_LETTER = /\p{Script=Latin}/u;
/** Web addresses and e-mail addresses stay as they are ("Text contains a URL … untouched"). */
const ADDRESS = /:\/\/|^www\.|@\S/iu;

interface Chunk {
  /** The word, without the signs around it, and where it starts. */
  readonly word: string;
  readonly start: number;
  /** A run of Latin words ends before this chunk (an Arabic word, a line break, the end of a sentence). */
  readonly breaksBefore: boolean;
  /** A run ends after this chunk (it ends a sentence, or is an Arabic word). */
  readonly breaksAfter: boolean;
  readonly latin: boolean;
}

/**
 * The length of the signs before a word (quotes, brackets, `#`, `@`); currency signs stay. A scan, not a pattern, so a
 * chunk of many signs costs linear time.
 */
function leadingSigns(chunk: string): number {
  let index = 0;
  while (index < chunk.length) {
    const character = String.fromCodePoint(chunk.codePointAt(index) ?? 0);
    if (WORD_CHARACTER.test(character) || CURRENCY_SIGNS.has(character)) break;
    index += character.length;
  }
  return index;
}

/**
 * Where the word ends: before the signs after it. `%` stays (`50%`), and so does an apostrophe right after 3, 7 or 9
 * (`3'`). A scan from the end, in linear time.
 */
function wordEnd(chunk: string): number {
  let end = chunk.length;
  while (end > 0) {
    const low = chunk.charCodeAt(end - 1);
    const width = low >= 0xdc00 && low <= 0xdfff && end >= 2 ? 2 : 1;
    const character = chunk.slice(end - width, end);
    if (WORD_CHARACTER.test(character) || character === '%') break;
    if (character === "'" && APOSTROPHE_DIGITS.has(chunk[end - 2] ?? '')) break;
    end -= width;
  }
  return end;
}

function chunksOf(text: string): Chunk[] {
  const chunks: Chunk[] = [];
  let previousEnd = 0;
  for (const match of text.matchAll(CHUNK)) {
    const raw = normalizeToken(match[0]);
    const lead = leadingSigns(raw);
    const body = raw.slice(lead);
    const trail = body.slice(wordEnd(body));
    const word = body.slice(0, body.length - trail.length);
    const start = match.index + lead;
    const arabic = ARABIC_LETTER.test(raw);
    chunks.push({
      word,
      start,
      breaksBefore: arabic || text.slice(previousEnd, match.index).includes('\n'),
      breaksAfter: arabic || SENTENCE_END.test(trail),
      latin:
        !arabic &&
        word !== '' &&
        word.length <= MAX_WORD &&
        LATIN_LETTER.test(word) &&
        !ADDRESS.test(word),
    });
    previousEnd = match.index + match[0].length;
  }
  return chunks;
}

/** Marks the words that a glossary term of several words covers. */
function glossaryCovered(words: readonly string[], glossary: Glossary): boolean[] {
  const covered = words.map(() => false);
  const lower = words.map((word) => word.toLowerCase());
  for (const term of glossary.multi) {
    for (let index = 0; index + term.length <= lower.length; index += 1) {
      if (term.every((part, offset) => lower[index + offset] === part)) {
        for (let offset = 0; offset < term.length; offset += 1) covered[index + offset] = true;
      }
    }
  }
  return covered;
}

/**
 * The span rule of Behavior 2 on one run of Latin words: a span when it has a strong Franco token and either ≥ 2 Franco
 * tokens, or Franco tokens for ≥ 50 % of a run of ≤ 3 words. The span goes from the first Franco token to the last.
 */
function spanOf(run: readonly FrancoToken[], text: string): FrancoSpan | undefined {
  const franco = run.filter((token) => token.kind === 'franco');
  const strong = franco.some((token) => !token.weak);
  const enough = franco.length >= 2 || (run.length <= SHORT_RUN && franco.length * 2 >= run.length);
  const first = franco[0];
  const last = franco.at(-1);
  if (!strong || !enough || !first || !last) return undefined;
  const tokens = run.slice(run.indexOf(first), run.indexOf(last) + 1);
  return { start: first.start, end: last.end, text: text.slice(first.start, last.end), tokens };
}

/**
 * The Franco tokens and spans of a text (Behavior 2). Runs of Latin words end at Arabic words, line breaks and the end
 * of a sentence; numbers and signs inside a run neither count nor end it. A lone guarded token (`B2B`, `5pm`) or a lone
 * weak one (`el`) makes no span; `7assan` alone does, and "7assan 5pm" flags only `7assan`.
 */
export function detectFranco(text: string, options: FrancoOptions = {}): FrancoDetection {
  const glossary = glossaryOf(options);
  const tokens: FrancoToken[] = [];
  const runs: FrancoToken[][] = [];
  let run: FrancoToken[] = [];
  const endRun = () => {
    if (run.length > 0) runs.push(run);
    run = [];
  };

  const chunks = chunksOf(text);
  const latin = chunks.filter((chunk) => chunk.latin);
  const covered = glossaryCovered(
    latin.map((chunk) => chunk.word),
    glossary,
  );
  let latinIndex = 0;
  for (const chunk of chunks) {
    if (chunk.breaksBefore) endRun();
    if (chunk.latin) {
      const verdict = covered[latinIndex] ? english('glossary') : classify(chunk.word, glossary);
      latinIndex += 1;
      const token: FrancoToken = {
        ...verdict,
        text: chunk.word,
        start: chunk.start,
        end: chunk.start + chunk.word.length,
      };
      tokens.push(token);
      run.push(token);
    }
    if (chunk.breaksAfter) endRun();
  }
  endRun();

  const spans = runs.flatMap((each) => spanOf(each, text) ?? []);
  return { tokens, spans };
}

/** Whether a text has a Franco span (`franco_spans` is not empty). */
export const hasFrancoSpan = (text: string, options?: FrancoOptions): boolean =>
  detectFranco(text, options).spans.length > 0;

/**
 * The Franco tokens left in a text after the English guard, weak ones included. The D-065 title check (F2.3 Behavior
 * 8a, 03-ai §3.4) fails a title that has any: an Arabic-script title keeps only English words in Latin.
 */
export const francoTokensOf = (text: string, options?: FrancoOptions): readonly FrancoToken[] =>
  detectFranco(text, options).tokens.filter((token) => token.kind === 'franco');
