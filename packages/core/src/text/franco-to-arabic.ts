// SPDX-License-Identifier: AGPL-3.0-only
// The Franco renderer of E2 F2.2 Behavior 2a (T2.2-12): it writes the Franco spans of a text in Arabic letters, so
// `text_clean` is Arabic-script even when no LLM cleanup runs. Deterministic, no model. The detector lives in
// `packages/i18n` (core imports no other package, 02 §1 rule 1), so the caller passes its spans in; `@dawwen/pipeline`
// joins the two (`renderFranco`). The safety rules are exact: English words stay Latin, and a Franco word that cannot
// be rendered with confidence stays Latin and is reported in `unrendered`; the renderer never guesses a word silently.

/** A Latin word of the text, as the Franco detector of `packages/i18n` reports it (`FrancoToken`). */
export interface FrancoRenderToken {
  readonly text: string;
  /** UTF-16 offsets in the text, end exclusive. */
  readonly start: number;
  readonly end: number;
  /** `english`: the English guard accepted it. `latin`: neither Franco nor English (a name, a typo). */
  readonly kind: 'franco' | 'english' | 'latin';
  /** The Arabic form of a Franco lexicon hit. */
  readonly arabic?: string;
}

/** A Franco span (`FrancoSpan` of the detector): its Latin words, Franco and English, in order. */
export interface FrancoRenderSpan {
  readonly tokens: readonly FrancoRenderToken[];
}

/** One spelling of a person, workspace or project (`entity_aliases`) and the entity's Arabic name. */
export interface FrancoAlias {
  /** A Latin or Franco spelling, one or more words: "7assan", "el ma3adi", "Zayed Kitchen". */
  readonly alias: string;
  /** What the renderer writes for it: "حسن", "المعادي". */
  readonly arabic: string;
}

export interface FrancoRenderOptions {
  /**
   * Latin and Franco aliases of the tenant's people, workspaces and projects (F2.6 Behavior 5 adds the Franco variants).
   * A spelling that two entities share with different Arabic names is ambiguous and not used.
   */
  readonly aliases?: Iterable<FrancoAlias>;
}

/** Which rule of Behavior 2a rendered a word: (i) the lexicon, (ii) an alias, (iii) the digit-letter map. */
export type FrancoRenderRule = 'lexicon' | 'alias' | 'digits';

/** A run of words the renderer wrote in Arabic (`franco_spans[{franco, arabic}]` of `text.cleanup`). */
export interface FrancoRendered {
  /** The Latin text, from the first word to the last, and its offsets in the input. */
  readonly franco: string;
  readonly start: number;
  readonly end: number;
  readonly arabic: string;
  readonly rule: FrancoRenderRule;
}

/** A Franco word left in Latin letters (Behavior 2a (v)), with its offsets in the input. */
export interface FrancoUnrendered {
  readonly text: string;
  readonly start: number;
  readonly end: number;
}

export interface FrancoRendering {
  /** The text with every rendered word in Arabic letters; everything else as it was. */
  readonly text: string;
  readonly rendered: readonly FrancoRendered[];
  /** Franco words that stay Latin: no rule could render them with confidence. */
  readonly unrendered: readonly FrancoUnrendered[];
}

/** Curly apostrophes as `'`, so `3’` is the `3'` of «غ» (as the detector reads it). */
const keyOf = (word: string) => word.replace(/[\u2018\u2019\u02BC]/gu, "'").toLowerCase();

/** The longest alias the renderer looks for, in words. */
const MAX_ALIAS_WORDS = 4;

interface AliasIndex {
  /** Alias key (lower-case words joined by one space) → Arabic name, or `null` when two entities share it. */
  readonly names: ReadonlyMap<string, string | null>;
  readonly longest: number;
}

function aliasIndexOf(aliases: Iterable<FrancoAlias>): AliasIndex {
  const names = new Map<string, string | null>();
  let longest = 0;
  for (const { alias, arabic } of aliases) {
    const words = keyOf(alias).split(/\s+/u).filter(Boolean);
    const name = arabic.trim();
    if (words.length === 0 || words.length > MAX_ALIAS_WORDS || name === '') continue;
    const key = words.join(' ');
    const known = names.get(key);
    names.set(key, known === undefined || known === name ? name : null);
    longest = Math.max(longest, words.length);
  }
  return { names, longest };
}

// The digit-letter map of Behavior 2a (iii).

/** Letters that always read one way. `2` is read by its place in the word (`digitLetterUnits`). */
const CONSONANTS: Readonly<Record<string, string>> = {
  "3'": 'غ',
  "7'": 'خ',
  "9'": 'ض',
  '3': 'ع',
  '4': 'ش',
  '5': 'خ',
  '6': 'ط',
  '7': 'ح',
  '8': 'غ',
  '9': 'ق',
  sh: 'ش',
  kh: 'خ',
  gh: 'غ',
  b: 'ب',
  t: 'ت',
  g: 'ج',
  j: 'ج',
  d: 'د',
  r: 'ر',
  z: 'ز',
  s: 'س',
  f: 'ف',
  q: 'ق',
  k: 'ك',
  l: 'ل',
  m: 'م',
  n: 'ن',
  h: 'ه',
  w: 'و',
  y: 'ي',
};
/**
 * Spellings with more than one reading, which make a word unrenderable: `th`/`dh` (ث or ت+ه, ذ or د+ه), `ch`, `ph`,
 * and the letters c, p, v, x that Egyptian Arabic has no single letter for.
 */
const AMBIGUOUS = /th|dh|ch|ph|[cpvx]/u;
/** The graphemes of a word, longest first: dotted digits, digraphs, then one character. */
const GRAPHEME = /[379]'|sh|kh|gh|./gu;
const VOWELS = new Set(['a', 'e', 'i', 'o', 'u']);
/** Two vowel letters that write one long vowel. Any other pair, and any longer run, is ambiguous. */
const LONG_VOWELS: Readonly<Record<string, string>> = {
  aa: 'ا',
  ee: 'ي',
  ii: 'ي',
  ei: 'ي',
  oo: 'و',
  ou: 'و',
  uu: 'و',
};

type Unit =
  | { readonly kind: 'consonant'; readonly key: string }
  | { readonly kind: 'vowel'; readonly key: string };

/** The word as consonants and vowel runs; `undefined` when a character has no reading. */
function digitLetterUnits(word: string): Unit[] | undefined {
  if (AMBIGUOUS.test(word)) return undefined;
  const units: Unit[] = [];
  for (const [grapheme] of word.matchAll(GRAPHEME)) {
    if (VOWELS.has(grapheme)) {
      const last = units.at(-1);
      if (last?.kind === 'vowel')
        units[units.length - 1] = { kind: 'vowel', key: last.key + grapheme };
      else units.push({ kind: 'vowel', key: grapheme });
    } else if (grapheme === '2' || grapheme in CONSONANTS) {
      units.push({ kind: 'consonant', key: grapheme });
    } else {
      return undefined;
    }
  }
  return units;
}

/** The consonants of `units` from `index` up to the next vowel, a doubled letter counting twice. */
function consonantsAfter(units: readonly Unit[], index: number): number {
  let count = 0;
  for (let next = index + 1; next < units.length && units[next]?.kind === 'consonant'; next += 1)
    count += 1;
  return count;
}

/**
 * The Arabic letters of one vowel run, or `undefined` when its reading is not certain. Conservative (Behavior 2a (iii)):
 * a long vowel written twice (`aa`, `ee`, `oo`) is written; a short vowel is dropped only where it must be short, before
 * two consonants (`7elw`, `ba3d`, `nefsy`), and `e`, the usual short vowel of Franco, also before a last consonant
 * (`a3mel`) or in an open syllable (`keda`). An `a`, `o` or `u` before one consonant may be long or short
 * (`7aga` حاجة, `yom` يوم) and a word-final `a`/`e` may be ة, ا, ى or ه: such words stay Latin.
 */
function vowelLetters(units: readonly Unit[], index: number): string | undefined {
  const { key } = units[index] as Unit;
  const initial = index === 0;
  const final = index === units.length - 1;
  if (key.length > 2) return undefined;
  if (key.length === 2) {
    const long = LONG_VOWELS[key];
    if (long === undefined) return undefined;
    if (!initial) return long;
    return long === 'ا' ? 'آ' : `${long === 'ي' ? 'إ' : 'أ'}${long}`;
  }
  if (initial) return key === 'e' || key === 'i' ? 'ا' : 'أ';
  if (final) return key === 'i' ? 'ي' : key === 'o' || key === 'u' ? 'و' : undefined;
  const following = consonantsAfter(units, index);
  if (following >= 2) return '';
  const lastSyllable = index + 2 === units.length;
  if (key === 'e') return '';
  if (key === 'i' && !lastSyllable) return 'ي';
  return undefined;
}

/**
 * Behavior 2a (iii): a Franco word through the digit-letter map (2 → أ/ء, 3 → ع, 5 → خ, 6 → ط, 7 → ح, 8 → غ, 9 → ق,
 * the dotted 3' 7' 9' → غ خ ض; `sh` → ش, `kh` → خ, `gh` → غ) with the vowel rules of `vowelLetters`; a doubled letter is
 * written once (`bekkallem` → بكلم). `undefined` when any part of the word has more than one reading, so the caller keeps
 * it Latin: `2` inside a word (ء or ق), a final `a`, a letter Arabic has no match for, a digit that is a number.
 */
export function francoDigitsToArabic(word: string): string | undefined {
  const units = digitLetterUnits(keyOf(word));
  if (!units?.some((unit) => unit.kind === 'consonant')) return undefined;
  let arabic = '';
  for (const [index, unit] of units.entries()) {
    if (unit.kind === 'vowel') {
      const letters = vowelLetters(units, index);
      if (letters === undefined) return undefined;
      arabic += letters;
      continue;
    }
    // A doubled letter is one letter with a shadda, which the pre-pass does not write.
    const previous = units[index - 1];
    if (previous?.kind === 'consonant' && previous.key === unit.key) continue;
    if (unit.key === '2') {
      if (index === 0) arabic += 'أ';
      else if (index === units.length - 1) arabic += 'ء';
      else return undefined;
      continue;
    }
    arabic += CONSONANTS[unit.key] ?? '';
  }
  return arabic;
}

// Rendering a text.

/** A lexicon form that a word joins: «الـ», «لـ», «بـ». */
const TATWEEL = '\u0640';

interface Piece {
  readonly start: number;
  readonly end: number;
  readonly arabic: string;
  readonly rule: FrancoRenderRule;
}

/** Whether only spaces (no line break, no sign) stand between two offsets. */
const spaceBetween = (text: string, from: number, to: number) =>
  from <= to && /^[^\S\n]*$/u.test(text.slice(from, to));

/** The longest alias that starts at `index`: words in a row with only spaces between them. */
function aliasAt(
  text: string,
  tokens: readonly FrancoRenderToken[],
  index: number,
  aliases: AliasIndex,
): { arabic: string; words: number } | undefined {
  const most = Math.min(aliases.longest, tokens.length - index);
  for (let words = most; words >= 1; words -= 1) {
    const run = tokens.slice(index, index + words);
    if (run.some((token) => token.kind === 'english')) continue;
    if (
      !run.every(
        (token, offset) =>
          offset === 0 || spaceBetween(text, run[offset - 1]?.end ?? 0, token.start),
      )
    ) {
      continue;
    }
    const arabic = aliases.names.get(run.map((token) => keyOf(token.text)).join(' '));
    if (arabic) return { arabic, words };
  }
  return undefined;
}

/**
 * Renders the Franco spans of `text` (F2.2 Behavior 2a), in this order for each word of a span: an alias of several
 * words ("el ma3adi" → المعادي) before the words alone; (i) a lexicon word to its fixed form (`bokra` → بكرة); (ii) a
 * person, workspace or project alias to the entity's Arabic name (`7assan` → حسن); (iii) a Franco word through the
 * digit-letter map; (iv) a word the English guard accepted stays Latin, and so does any other non-Franco word; (v) a
 * Franco word none of these can render stays Latin and is listed in `unrendered`. A rendered «الـ», «لـ» or «بـ» joins
 * the rendered word after it ("el beit" → البيت) and stays apart before a Latin one ("el meeting" → "الـ meeting").
 * Text outside the spans is not touched. `spans` come from `detectFranco` of `packages/i18n` on this same text.
 */
export function francoToArabic(
  text: string,
  spans: readonly FrancoRenderSpan[],
  options: FrancoRenderOptions = {},
): FrancoRendering {
  const aliases = aliasIndexOf(options.aliases ?? []);
  const pieces: Piece[] = [];
  const unrendered: FrancoUnrendered[] = [];

  for (const { tokens } of spans) {
    for (let index = 0; index < tokens.length;) {
      const token = tokens[index] as FrancoRenderToken;
      const alias = aliases.names.size > 0 ? aliasAt(text, tokens, index, aliases) : undefined;
      if (alias && alias.words > 1) {
        const last = tokens[index + alias.words - 1] as FrancoRenderToken;
        pieces.push({ start: token.start, end: last.end, arabic: alias.arabic, rule: 'alias' });
        index += alias.words;
        continue;
      }
      index += 1;
      if (token.kind === 'english') continue;
      if (token.kind === 'franco' && token.arabic) {
        pieces.push({ start: token.start, end: token.end, arabic: token.arabic, rule: 'lexicon' });
      } else if (alias) {
        pieces.push({ start: token.start, end: token.end, arabic: alias.arabic, rule: 'alias' });
      } else if (token.kind === 'franco') {
        const digits = francoDigitsToArabic(token.text);
        if (digits)
          pieces.push({ start: token.start, end: token.end, arabic: digits, rule: 'digits' });
        else unrendered.push({ text: token.text, start: token.start, end: token.end });
      }
    }
  }

  pieces.sort((a, b) => a.start - b.start);
  const rendered = pieces.map((piece) => ({
    franco: text.slice(piece.start, piece.end),
    ...piece,
  }));
  return { text: writePieces(text, pieces), rendered, unrendered };
}

/**
 * The text with each piece in place of its words. A piece that ends in a tatweel («الـ», «لـ», «بـ») joins the piece
 * right after it when only spaces stand between them; «لـ» and «الـ…» make «لل…» (`l elbeit` → للبيت), and «الـ» before
 * a word that has its own «ال» adds nothing (`el sob7` → الصبح).
 */
function writePieces(text: string, pieces: readonly Piece[]): string {
  const written = pieces.map((piece) => piece.arabic);
  let output = '';
  let cursor = 0;
  let joined = false;
  for (const [index, piece] of pieces.entries()) {
    if (!joined) output += text.slice(cursor, piece.start);
    let arabic = written[index] ?? '';
    const next = pieces[index + 1];
    joined =
      arabic.endsWith(TATWEEL) && next !== undefined && spaceBetween(text, piece.end, next.start);
    if (joined) {
      arabic = arabic.slice(0, -1);
      const after = written[index + 1] ?? '';
      if (after.startsWith('ال') && arabic === 'ال') arabic = '';
      else if (after.startsWith('ال') && arabic === 'ل') written[index + 1] = after.slice(1);
    }
    output += arabic;
    cursor = piece.end;
  }
  return output + text.slice(cursor);
}
