// SPDX-License-Identifier: AGPL-3.0-only
// The three search keys of SPIKE-08 (docs/spikes/SPIKE-08.md "The keys"; 02-architecture §2.1 *Text search*). The
// server writes them to `items.search_norm` (T3.5-01) and devices to `local_search` (T3.5-20); SQL keeps no copy of the
// rules, so the two indexes cannot drift. Changing any output here means bumping `SEARCH_KEYS_VERSION`, which rebuilds
// both indexes.
import { normalizeArabic } from './normalize.js';
import { cachedByText } from './text-cache.js';

/**
 * The version of the rules below. Bump it whenever a key of any word changes; stored keys carry it
 * (`local_search.normalizer_version`) and are rewritten in the background when it differs. It does not cover
 * `normalizeArabic` alone (`name_norm`, `alias_norm`): those rules change only with a tested migration backfill.
 */
export const SEARCH_KEYS_VERSION = 1;

/** The keys of one word. */
export interface WordKeys {
  /** Folded word (weight A): `normalizeArabic`, split at every sign that is not a letter or digit. */
  readonly word: string;
  /** Light stem (weight B): one prefix and one suffix less, for Arabic words; the folded word otherwise. */
  readonly stem: string;
  /**
   * Sound keys (weight C), at least one. The first is the key of SPIKE-08; a Latin word with a `2` gets a second key
   * that reads the `2` as a hamza instead of ق (`ta2meen` → تأمين, a miss SPIKE-08 left to this task).
   */
  readonly sounds: readonly string[];
}

/**
 * A word: letters and digits, plus the apostrophe of Franco `3'`, `7'` and `9'` (غ, خ, ض). Marks are already gone,
 * except those of Latin letters that NFKC keeps apart, so they stay in the word.
 */
const WORD = /(?:[\p{L}\p{N}\p{M}]|(?<=[379])'(?=\p{L}))+/gu;
const NUMBER = /^\p{N}+$/u;
const ARABIC = /\p{Script=Arabic}/u;

/** Prefixes of the stem, longest first: ال, بال, كال or لل, also after و or ف. */
const PREFIXES = ['ال', 'بال', 'كال', 'لل']
  .flatMap((prefix) => [prefix, `و${prefix}`, `ف${prefix}`])
  .sort((a, b) => b.length - a.length);
/** Suffixes of the stem, longest first. */
const SUFFIXES = ['ات', 'ين', 'ون', 'يه', 'نا', 'ها', 'هم', 'ه', 'ي'];
/** Letters a stem keeps at least. */
const MIN_STEM = 3;

/**
 * The signs of the sound key: letters that sound alike share one, so a key is a string of Arabic letters (FTS5 splits
 * at anything else). ه shares the sign of ح because Franco writes both as `h` (`kahraba`, `7assan`/`hassan`).
 */
const ARABIC_SIGNS: Readonly<Record<string, string>> = {
  ب: 'ب',
  پ: 'ب',
  ت: 'ت',
  ط: 'ت',
  ث: 'س',
  س: 'س',
  ص: 'س',
  ج: 'ج',
  گ: 'ج',
  چ: 'ج',
  ح: 'ح',
  ه: 'ح',
  خ: 'خ',
  د: 'د',
  ض: 'د',
  ذ: 'ز',
  ز: 'ز',
  ظ: 'ز',
  ر: 'ر',
  ش: 'ش',
  ع: 'ع',
  غ: 'غ',
  ف: 'ف',
  ڤ: 'ف',
  ق: 'ق',
  ك: 'ك',
  ک: 'ك',
  ل: 'ل',
  م: 'م',
  ن: 'ن',
};
/** Arabic long vowels: left out of the key unless it would keep fewer than two signs. */
const ARABIC_VOWELS: Readonly<Record<string, string>> = { ا: 'ا', و: 'و', ي: 'ي', ی: 'ي' };

/** Franco and Latin spellings, longest first, to the same signs (SPIKE-08 "Sound key of Latin words"). */
const LATIN_SIGNS: readonly (readonly [string, string])[] = (
  [
    ["3'", 'غ'],
    ["7'", 'خ'],
    ["9'", 'د'],
    ['sh', 'ش'],
    ['gh', 'غ'],
    ['kh', 'خ'],
    ['2', 'ق'],
    ['q', 'ق'],
    ['3', 'ع'],
    ['4', 'ش'],
    ['5', 'خ'],
    ['6', 'ت'],
    ['7', 'ح'],
    ['h', 'ح'],
    ['8', 'ق'],
    ['9', 'س'],
    ['b', 'ب'],
    ['p', 'ب'],
    ['t', 'ت'],
    ['d', 'د'],
    ['z', 'ز'],
    ['s', 'س'],
    ['c', 'ك'],
    ['k', 'ك'],
    ['x', 'كس'],
    ['g', 'ج'],
    ['j', 'ج'],
    ['f', 'ف'],
    ['v', 'ف'],
    ['l', 'ل'],
    ['m', 'م'],
    ['n', 'ن'],
    ['r', 'ر'],
  ] satisfies [string, string][]
).sort((a, b) => b[0].length - a[0].length);
/** Latin vowels, `w` and `y`: left out of the key unless it would keep fewer than two signs. */
const LATIN_VOWELS: Readonly<Record<string, string>> = {
  a: 'ا',
  e: 'ي',
  i: 'ي',
  y: 'ي',
  o: 'و',
  u: 'و',
  w: 'و',
};
/** The Latin article written onto a word ("elkahraba"), and Egyptian endings ("fatoret", "3arabeya", "mowazafeen"). */
const LATIN_ARTICLES = ['el', 'al'];
const LATIN_ENDINGS = ['eya', 'iya', 'een', 'at', 'et'];

/** Words left out of a search (SPIKE-08), folded. */
const STOP_WORDS: ReadonlySet<string> = new Set(['في', 'من', 'علي', 'مع', 'عن', 'el', 'al', 'il']);

/** Folded words of `text`, in order: `normalizeArabic`, then every sign that is not a letter or digit splits words. */
export function foldWords(text: string): string[] {
  return normalizeArabic(text).match(WORD) ?? [];
}

/** The light stem of a folded Arabic word (SPIKE-08); any other word is its own stem. */
export function stemWord(word: string): string {
  if (!ARABIC.test(word)) return word;
  let stem = word;
  const prefix = PREFIXES.find((p) => stem.startsWith(p) && stem.length - p.length >= MIN_STEM);
  if (prefix) stem = stem.slice(prefix.length);
  const suffix = SUFFIXES.find((s) => stem.endsWith(s) && stem.length - s.length >= MIN_STEM);
  if (suffix) stem = stem.slice(0, -suffix.length);
  return stem;
}

/** Signs and long vowels of one spelling, in order; a vowel is `[vowel]` so the key can leave it out. */
type Sound = readonly { readonly sign: string; readonly vowel: boolean }[];

const arabicSound = (stem: string): Sound =>
  [...stem].flatMap((letter): Sound => {
    const sign = ARABIC_SIGNS[letter];
    if (sign) return [{ sign, vowel: false }];
    const vowel = ARABIC_VOWELS[letter];
    return vowel ? [{ sign: vowel, vowel: true }] : [];
  });

const trimLatin = (word: string): string => {
  let rest = word;
  const article = LATIN_ARTICLES.find(
    (a) => rest.startsWith(a) && rest.length - a.length >= MIN_STEM,
  );
  if (article) rest = rest.slice(article.length);
  const ending = LATIN_ENDINGS.find((e) => rest.endsWith(e) && rest.length - e.length >= MIN_STEM);
  return ending ? rest.slice(0, -ending.length) : rest;
};

const latinSound = (word: string): Sound => {
  const sound: { sign: string; vowel: boolean }[] = [];
  for (let at = 0; at < word.length;) {
    const match = LATIN_SIGNS.find(([spelling]) => word.startsWith(spelling, at));
    if (match) {
      for (const sign of match[1]) sound.push({ sign, vowel: false });
      at += match[0].length;
      continue;
    }
    const vowel = LATIN_VOWELS[word[at] ?? ''];
    if (vowel) sound.push({ sign: vowel, vowel: true });
    at += 1;
  }
  return sound;
};

/**
 * The key of a sound: its signs without the long vowels, a doubled sign once. A key keeps at least two signs, so a word
 * with fewer consonants keeps its vowels ("yom" and يوم give يوم), and the word itself when even that is too short.
 */
const soundKey = (sound: Sound, word: string): string => {
  const key = (withVowels: boolean) =>
    sound
      .filter((s) => withVowels || !s.vowel)
      .map((s) => s.sign)
      .filter((sign, i, signs) => sign !== signs[i - 1])
      .join('');
  for (const withVowels of [false, true]) {
    const k = key(withVowels);
    if ([...k].length >= 2) return k;
  }
  return word;
};

/** The keys of one folded word (an item of `foldWords`). */
export function wordKeys(word: string): WordKeys {
  if (NUMBER.test(word)) return { word, stem: word, sounds: [word] };
  const stem = stemWord(word);
  if (ARABIC.test(word)) return { word, stem, sounds: [soundKey(arabicSound(stem), word)] };
  // NFD drops the accents of Latin letters (café → cafe) for the sound only.
  const latin = trimLatin(word.normalize('NFD').replace(/\p{M}/gu, ''));
  const sounds = [soundKey(latinSound(latin), word)];
  if (latin.includes('2')) {
    const hamza = soundKey(latinSound(latin.replaceAll('2', '')), word);
    if (hamza !== sounds[0]) sounds.push(hamza);
  }
  return { word, stem, sounds };
}

/**
 * The consonant signs of one folded word, in order: the sound key without its long vowels, a doubled sign once, and no
 * minimum length, after an article written onto the word (ال، لل، بال… or `el`, `al`). Not a search key: it compares a
 * half-typed word with a name by sound, so "7as" and "hass" find «حسن» (F1.3 autocomplete). A number gives itself.
 */
export function consonantSigns(word: string): string {
  return cachedConsonantSigns(word);
}

const cachedConsonantSigns = cachedByText(consonantSignsUncached);

function consonantSignsUncached(word: string): string {
  if (NUMBER.test(word)) return word;
  let sound: Sound;
  if (ARABIC.test(word)) {
    const prefix = PREFIXES.find((p) => word.startsWith(p) && word.length - p.length >= MIN_STEM);
    sound = arabicSound(prefix ? word.slice(prefix.length) : word);
  } else {
    const latin = word.normalize('NFD').replace(/\p{M}/gu, '');
    const article = LATIN_ARTICLES.find(
      (a) => latin.startsWith(a) && latin.length - a.length >= MIN_STEM,
    );
    sound = latinSound(article ? latin.slice(article.length) : latin);
  }
  return sound
    .filter((s) => !s.vowel)
    .map((s) => s.sign)
    .filter((sign, i, signs) => sign !== signs[i - 1])
    .join('');
}

/** The keys of every word of `text`, in order, for an index (the server's `search_norm`, the device's `local_search`). */
export function searchKeys(text: string): WordKeys[] {
  return foldWords(text).map(wordKeys);
}

/** The keys of the words of a search, without the words SPIKE-08 leaves out (في، من، على، مع، عن, `el`, `al`, `il`). */
export function queryKeys(text: string): WordKeys[] {
  return foldWords(text)
    .filter((word) => !STOP_WORDS.has(word))
    .map(wordKeys);
}
