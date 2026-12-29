// SPDX-License-Identifier: AGPL-3.0-only
// The matching form of a person's name (E4 F4.4 Behavior 2, E2 F2.6 Behavior 3): `entity_aliases.alias_norm` for
// `entity_type='person'` and the people lookups. The display keeps what the user typed; only matching uses this.
// The Arabic fold is `normalizeArabic` (F4.1), never a copy of it.
import { normalizeArabic } from './normalize.js';
import { detectScript } from './script.js';
import { cachedByText } from './text-cache.js';

/**
 * Titles that come before a name, as `normalizeArabic` folds them (lower case, أ → ا, ة → ه). Stripped for matching
 * only: "أستاذ حسن", "الحاج حسن" and "حسن" are the same person.
 */
const LEADING_TITLES = new Set([
  // Arabic
  'استاذ',
  'الاستاذ',
  'استاذه',
  'الاستاذه',
  'مستر',
  'مهندس',
  'المهندس',
  'مهندسه',
  'المهندسه',
  'باشمهندس',
  'الباشمهندس',
  'بشمهندس',
  'البشمهندس',
  'باشمهندسه',
  'دكتور',
  'الدكتور',
  'دكتوره',
  'الدكتوره',
  'حاج',
  'الحاج',
  'حاجه',
  'الحاجه',
  'حج',
  'الحج',
  'حجه',
  'الحجه',
  'مدام',
  'المدام',
  'انسه',
  'الانسه',
  'ست',
  'الست',
  'طنط',
  'عم',
  'عمو',
  'ابله',
  'الواد',
  'البت',
  'اسطى',
  'الاسطى',
  'اسطي',
  'الاسطي',
  'المعلم',
  'معلم',
  'كابتن',
  'الكابتن',
  'شيخ',
  'الشيخ',
  'يا',
  // Latin and Franco
  'mr',
  'mrs',
  'ms',
  'miss',
  'mister',
  'madam',
  'madame',
  'mme',
  'dr',
  'doctor',
  'dktor',
  'eng',
  'engineer',
  'prof',
  'professor',
  'capt',
  'captain',
  'sheikh',
  'shaikh',
  'haj',
  'hajj',
  'hag',
  'hagg',
  'hajja',
  'hagga',
  'ostaz',
  'ostaza',
  'ostaaz',
  'ustaz',
  'ustaza',
  'ustadh',
  'mohandes',
  'bashmohandes',
  'bashmohandis',
  'tant',
  'tante',
  'abla',
  '3am',
  '3amo',
  'amo',
  'ya',
]);
/** Abbreviated titles, which count only with their dot or slash: "أ. حسن", "د/ منى", "م.كريم". */
const ABBREVIATED_TITLES = new Set(['ا', 'م', 'د']);
/** Titles that come after a name: "حسن باشا", "سلوى هانم". */
const TRAILING_TITLES = new Set([
  'باشا',
  'بيه',
  'بك',
  'هانم',
  'افندي',
  'basha',
  'pasha',
  'bey',
  'beh',
  'bek',
  'hanem',
  'afandi',
  'effendi',
]);

/** The first word of a kunya, folded: أبو for a father, أم for a mother. */
const KUNYA_ARABIC = new Set(['ابو', 'ام']);
const KUNYA_LATIN: Readonly<Record<string, string>> = {
  abu: 'abu',
  abo: 'abu',
  abou: 'abu',
  aboo: 'abu',
  um: 'om',
  umm: 'om',
  om: 'om',
  omm: 'om',
  oum: 'om',
  oumm: 'om',
};

/**
 * Franco digits of names (F4.4 Behavior 2): 2→ء, 3→ع, 5→خ, 7→ح, 8→غ, 9→ق, and the dotted 3' and 7'. One letter each, not
 * the ranked lists of `EGYPTIAN_LEXICON.francoDigits`, so a name always folds the same way.
 */
const FRANCO_LETTERS: Readonly<Record<string, string>> = {
  "3'": 'غ',
  "7'": 'خ',
  '2': 'ء',
  '3': 'ع',
  '5': 'خ',
  '7': 'ح',
  '8': 'غ',
  '9': 'ق',
};
const FRANCO = /3'|7'|[235789]/g;

/**
 * Spelling rules for Latin names, in order. The usual variants of Egyptian transliteration meet: "ph"/"f", "q"/"k",
 * "j"/"g" (Gamal/Jamal), "ch"/"sh" (Cherif), "ee"/"i", "u"/"ou"/"oo"/"o", doubled letters, a final "ah"/"a" and a
 * final "y"/"i" (Magdy/Magdi).
 */
const LATIN_RULES: readonly (readonly [RegExp, string])[] = [
  [/ph/g, 'f'],
  [/q/g, 'k'],
  [/j/g, 'g'],
  [/ch/g, 'sh'],
  [/ee/g, 'i'],
  [/ou|oo|u/g, 'o'],
  [/([a-z])\1+/g, '$1'],
  [/(?<=..)ah$/, 'a'],
  [/(?<=[a-z][^aeiouy])y$/, 'i'],
];
const spell = (word: string) =>
  LATIN_RULES.reduce((text, [pattern, replacement]) => text.replace(pattern, replacement), word);

/**
 * Names whose spellings the rules above do not join, the usual one first. Both sides pass through `spell` when the
 * module loads, so a spelling is listed as people write it.
 */
const LATIN_NAMES: readonly (readonly string[])[] = [
  [
    'mohamed',
    'mohammed',
    'muhammad',
    'mohamad',
    'mohammad',
    'muhammed',
    'mohamd',
    'mhamed',
    'mouhamed',
  ],
  ['ahmed', 'ahmad', 'ahmd'],
  ['mahmoud', 'mahmood', 'mahmud'],
  ['mostafa', 'mustafa', 'moustafa', 'mostapha', 'mustapha'],
  ['hussein', 'hussain', 'husayn', 'hossein', 'hosein', 'husein', 'hussien', 'hosain', 'hosin'],
  ['hassan', 'hasan'],
  ['hosny', 'hosni', 'husni', 'housni'],
  ['khaled', 'khalid'],
  ['tarek', 'tariq', 'tarik', 'tareq'],
  ['amr', 'amro', 'amru', 'amrou'],
  ['ali', 'aly'],
  ['omar', 'umar', 'omer'],
  ['osama', 'usama', 'ossama', 'oussama'],
  ['youssef', 'yousef', 'yusuf', 'yousif', 'youssif', 'yossef', 'yusef'],
  ['ibrahim', 'ebrahim', 'ibraheem', 'brahim'],
  ['ismail', 'esmail', 'ismael', 'esmaeel', 'ismaeel'],
  ['islam', 'eslam'],
  ['ihab', 'ehab'],
  ['imad', 'emad'],
  ['essam', 'esam', 'issam'],
  ['hesham', 'hisham'],
  ['sherif', 'sharif', 'cherif'],
  ['sayed', 'sayyed', 'sayid', 'saied', 'sayyid'],
  ['saeed', 'said'],
  ['adel', 'adil'],
  ['ayman', 'aiman'],
  ['nagib', 'naguib', 'najib', 'nageeb'],
  ['yehia', 'yahia', 'yahya', 'yehya', 'yahiya'],
  ['zakaria', 'zakariya', 'zakariyya', 'zakariah'],
  ['ragab', 'rajab'],
  ['fatma', 'fatima', 'fatmah', 'fatimah'],
  ['aisha', 'aysha', 'aicha', 'eisha', 'aesha'],
  ['mariam', 'maryam', 'mariem', 'meriam', 'miriam'],
  ['zeinab', 'zainab', 'zaynab', 'zeynab'],
  ['rania', 'ranya'],
  ['reham', 'riham'],
  ['shaimaa', 'shaima', 'shymaa', 'shayma'],
  ['yasmin', 'yasmine', 'yasmeen', 'jasmin'],
  ['hoda', 'huda'],
  ['mona', 'muna'],
  ['nour', 'noor', 'nur'],
  ['abdallah', 'abdullah', 'abdalla', 'abdulla'],
];

/** Joined prefixes of "Abd el-…" names: "abdelrahman", "abdulrahman", "abdurrahman", "abdallah". */
const ABD_JOINED = /^abd(?:el|al|ul|ol|il|ur|ar|er)(?=[a-z]{2})/;
/** "Abd", "Abdel", "Abdul" as a word of their own: "Abd Rahman", "Abdel Rahman", "Abdul Aziz". */
const ABD_WORD = /^abd(?:el|al|ul|ol|il)?$/;
/** The article of a separated "Abd el …" or "El …": joined to the word after it. */
const ARTICLES = new Set(['el', 'al', 'ul', 'ol', 'il']);

const NAME_TABLE: ReadonlyMap<string, string> = (() => {
  const table = new Map<string, string>();
  for (const [usual, ...others] of LATIN_NAMES) {
    const target = spellWord(usual ?? '');
    for (const variant of others) table.set(spellWord(variant), target);
  }
  return table;
})();

/** The spelling of one Latin word: the "abd el" prefix, then the rules. Not the table (`NAME_TABLE` is built with it). */
function spellWord(word: string): string {
  return spell(word.replace(ABD_JOINED, 'abdel'));
}

/** Printable ASCII only: no marks to drop, and NFD leaves it as it is. */
const ASCII = /^[ -~]*$/;
/** A word in Latin letters, with the digits and apostrophe of Franco. */
const LATIN_WORD = /^[a-z0-9']+$/;

/** One word of a name, folded: Arabic by `normalizeArabic`; Latin and Franco by the digits, rules and name table. */
const foldWord = cachedByText(foldWordUncached);

function foldWordUncached(word: string): string {
  if (!LATIN_WORD.test(word)) return word;
  if (/^[0-9]+$/.test(word)) return word;
  if (detectScript(word) === 'franco') {
    // A Franco digit becomes its letter; the Latin letters around it get the same rules as a Latin word.
    return word
      .split(FRANCO)
      .map((part) => spell(part.replace(/'/g, '')))
      .reduce((text, part, index) => {
        const digit = word.match(FRANCO)?.[index - 1] ?? '';
        return text + (FRANCO_LETTERS[digit] ?? '') + part;
      });
  }
  const spelled = spellWord(word.replace(/'/g, ''));
  return NAME_TABLE.get(spelled) ?? spelled;
}

interface Word {
  /** As typed, for `kunyaOf`. */
  readonly raw: string;
  /** Folded by `normalizeArabic`, with the dot or slash of an abbreviation. */
  readonly folded: string;
}

/**
 * Splits a name into words: spaces, hyphens and underscores separate them, and a dot or slash ends one ("د.أحمد"). The
 * Latin marks go ("José" → "jose") and an Arabic "أبوعلي" becomes "ابو علي", the spelling of the kunya.
 */
function words(name: string): Word[] {
  const text = name.normalize('NFKC');
  const parts = (/[./]/.test(text) ? text.replace(/([./])/g, '$1 ') : text)
    .split(/[\s\-_،,]+/u)
    .filter(Boolean);
  return parts.flatMap(wordsOfPart);
}

/** The words of one typed part: none when it folds to nothing, two for a joined kunya ("أبوعلي"). */
const wordsOfPart = cachedByText((raw: string): readonly Word[] => {
  const unmarked = ASCII.test(raw)
    ? raw
    : raw.normalize('NFD').replace(/(?<=\p{Script=Latin})\p{M}+/gu, '');
  const folded = normalizeArabic(unmarked);
  if (!folded) return [];
  const kunya = folded.startsWith('ابو') ? /^(ابو)(\p{Script=Arabic}{2,})$/u.exec(folded) : null;
  if (kunya?.[1] && kunya[2]) {
    return [
      { raw, folded: kunya[1] },
      { raw: '', folded: kunya[2] },
    ];
  }
  return [{ raw, folded }];
});

const isLeadingTitle = (word: string) => {
  const abbreviation = /^(.+)[./]$/u.exec(word)?.[1];
  if (abbreviation !== undefined)
    return ABBREVIATED_TITLES.has(abbreviation) || LEADING_TITLES.has(abbreviation);
  return LEADING_TITLES.has(word);
};
/** A word without its punctuation: the dot of an abbreviation, brackets, quotes. The apostrophe of Franco "3'" stays. */
const bare = cachedByText((word: string) => word.replace(/[^\p{L}\p{N}']+/gu, ''));

/** The words left once titles are gone: leading ones (any number), then trailing ones. A name that is only titles stays. */
function withoutTitles(all: readonly Word[]): Word[] {
  let start = 0;
  let end = all.length;
  while (start < end - 1 && isLeadingTitle(all[start]?.folded ?? '')) start += 1;
  while (end - 1 > start && TRAILING_TITLES.has(bare(all[end - 1]?.folded ?? ''))) end -= 1;
  return all.slice(start, end);
}

/** Joins "abd el rahman" and "el sayed" into one word, the Arabic "عبد الرحمن" into "عبدالرحمن", and spells a kunya. */
function joined(list: readonly string[]): string[] {
  const result: string[] = [];
  for (let index = 0; index < list.length; index += 1) {
    const word = list[index] ?? '';
    const next = list[index + 1];
    const after = list[index + 2];
    if (word === 'عبد' && next?.startsWith('ال')) {
      result.push(word + next);
      index += 1;
    } else if (word === 'abd' && next && ARTICLES.has(next) && after) {
      result.push(`abdel${after}`);
      index += 2;
    } else if (ABD_WORD.test(word) && next && LATIN_WORD.test(next)) {
      result.push(`abdel${next}`);
      index += 1;
    } else if (ARTICLES.has(word) && next && LATIN_WORD.test(next)) {
      result.push(`el${next}`);
      index += 1;
    } else if (KUNYA_LATIN[word] && next) {
      result.push(KUNYA_LATIN[word]);
    } else {
      result.push(word);
    }
  }
  return result;
}

/**
 * The matching form of a person's name (F4.4 Behavior 2): the Arabic fold of `normalizeArabic`, titles stripped
 * ("أستاذ"، "أ."، "م."، "باشمهندس"، "دكتور"، "د."، "حاج"، "مدام"، "عم"، "الواد"، "البت"، "Mr", "Eng." and the like, and
 * "باشا"/"بيه"/"هانم" after the name), a kunya kept ("أبو علي", "Abu Ali", "أبوعلي" → "ابو علي"), Franco digits as
 * letters ("7assan" → "حasan") and Latin spellings joined ("Mohammed", "Muhammad" → "mohamed"). Two names that give the
 * same text are the same name; the display keeps what the user typed.
 */
export function normalizePersonName(name: string): string {
  const kept = withoutTitles(words(name)).map((word) => bare(word.folded));
  const text = joined(kept.filter(Boolean)).map(foldWord).join(' ');
  // The fold again: a Franco "2" became "ء", which the fold drops like any other hamza.
  return normalizeArabic(text);
}

/**
 * The kunya in a name, as typed, for its own alias (F4.4 Behavior 2): "أبو علي" of "الحاج حسن أبو علي", "Om Youssef" of
 * "Om Youssef". The first "أبو"/"أم" (or Abu/Abo/Om/Umm) with the word after it; `null` when there is none.
 */
export function kunyaOf(name: string): string | null {
  const all = words(name);
  for (let index = 0; index < all.length - 1; index += 1) {
    const word = all[index];
    const next = all[index + 1];
    if (!word || !next || isLeadingTitle(next.folded)) continue;
    if (KUNYA_ARABIC.has(word.folded) || KUNYA_LATIN[word.folded]) {
      // "أبوعلي" is one word typed and two here: its second half has no text of its own.
      return next.raw ? `${word.raw} ${next.raw}` : word.raw;
    }
  }
  return null;
}
