// SPDX-License-Identifier: AGPL-3.0-only
// The mention normalizer of E2 F2.6 Behavior 3 (T2.6-01): a person as the owner names them in a capture ("يا أستاذ
// حسن", "الواد حسن بتاع المخزن", "مدام سلوى من البنك", "ya 3am Sayed") becomes the keys that people resolution looks up
// in `entity_aliases.alias_norm`, plus the signals the fold throws away: the titles, the vocative and the qualifier.
// The name itself folds with `normalizePersonName`, never a copy of it, so a mention key and a stored alias compare
// the same way on every device and on the server.
import { normalizeArabic } from './normalize.js';
import { type NameWord, nameWords, normalizePersonName } from './person-name.js';
import { type AliasScript, detectScript } from './script.js';
import { isVocative, leadingTitleOf, type PersonTitle, trailingTitleOf } from './titles.js';

/** A person mention, normalized. */
export interface PersonMention {
  /** The name as typed or spoken, without titles, vocative and qualifier: "سلوى" of "مدام سلوى من البنك". */
  readonly name: string;
  /** `normalizePersonName(name)`: the `alias_norm` that an exact alias match looks up. Empty when there is no name. */
  readonly key: string;
  /**
   * `key` without a leading article ("السيد" → «سيد», "el Sayed" → "sayed"), or `key` itself. A second lookup only:
   * the alias generator (T2.6-02) stores both forms of a name, so a hit on `key` is the stronger one.
   */
  readonly bareKey: string;
  /** `key` then `bareKey`, without repeats or empty keys. */
  readonly keys: readonly string[];
  /** The titles around the name, in order: "الحاج دكتور حسن" → hajj, doctor. Tells "الواد حسن" from "أستاذ حسن". */
  readonly titles: readonly PersonTitle[];
  /** The mention calls the person: "يا حسن", "ياعم حسن", "ya Mona". */
  readonly vocative: boolean;
  /** What follows "بتاع"/"من"/"اللي", folded: «المخزن» of "حسن بتاع المخزن". A routing hint, not part of the name. */
  readonly qualifier: string | null;
  /** The writing of `name` (`entity_aliases.script`). */
  readonly script: AliasScript;
}

/**
 * Words that start a qualifier after the name, folded: "حسن بتاع المخزن", "سلوى من البنك", "حسن اللي في الشركة",
 * "Hassan bta3 el makhzan", "Salwa from the bank". Never the first word of a mention.
 */
const QUALIFIERS = new Set([
  'بتاع',
  'بتاعه',
  'بتاعت',
  'بتوع',
  'من',
  'اللي',
  'الي',
  'bta3',
  'beta3',
  'bta3et',
  'beta3et',
  'btaa3',
  'men',
  'min',
  'mn',
  'elly',
  'elli',
  'illi',
  'from',
]);
/** "بتاعنا", "بتاعي", "بتوعنا": the possessive with its pronoun is a qualifier too. */
const POSSESSIVE = /^(?:بتاع|بتوع)\p{Script=Arabic}{0,3}$/u;

/** The vocative and a title in one word: «يسطا» and «ياسطى» are «يا أسطى». */
const VOCATIVE_TITLES: Readonly<Record<string, PersonTitle>> = {
  يسطا: 'usta',
  يسطي: 'usta',
  ياسطا: 'usta',
  ياسطي: 'usta',
  yasta: 'usta',
  yosta: 'usta',
};

/**
 * Folded names that start with «ال» that is not the article: "إلهام", "إلياس", "ألطاف" lose their hamza in the fold,
 * and stripping «ال» from them would make another name.
 */
const NOT_ARTICLE = new Set([
  'الهام',
  'الياس',
  'اليسا',
  'اليسار',
  'الماظ',
  'الماس',
  'الطاف',
  'البرت',
  'الفريد',
  'اليكس',
  'الكسندر',
  'الكسندرا',
  'اليزابيث',
  'الينا',
  'الان',
]);
/** Letters a word keeps at least once its article is gone: «الله», «اللي», «الست» keep theirs. */
const MIN_BARE = 3;

/**
 * A folded Arabic word without its article «ال», for the sun letters («الشيف» → «شيف») and the moon letters («المنيو»
 * → «منيو») alike: the article is written the same before both. The word itself when it has none, when too little would
 * be left, when another «ال» follows (so that the result is stable), or when «ال» is part of a name («الهام»).
 */
export function withoutArticle(word: string): string {
  if (!word.startsWith('ال') || NOT_ARTICLE.has(word)) return word;
  const rest = word.slice(2);
  if ([...rest].length < MIN_BARE || rest.startsWith('ال')) return word;
  return rest;
}

/** A word without signs other than the dot or slash of an abbreviation, which `leadingTitleOf` reads. */
const bare = (word: string) => word.replace(/[^\p{L}\p{N}'./]+/gu, '').replace(/[./]+$/u, '');

/** The Latin article as a word of its own: "el Sayed", "al Nour". */
const LATIN_ARTICLE = /^(?:el|al|il|ul|ol)$/;
/**
 * The article before a sun letter, written as it sounds: "es Sayed", "esh Sherif", "en Nour", "er Rahman", "ed Din",
 * "et Tahrir", "ez Zamalek". It counts only when the next word starts with the same sound.
 */
const LATIN_SUN_ARTICLE = /^[ea](sh|th|dh|[tdrzsnl])$/;

/**
 * Whether `word` is a Latin article before `next`. Besides "el", which is never a name, the article must be joined to
 * the next word by a hyphen in the mention ("al-Nour", "es-Sayed"), so that "Al Pacino" and "Ed Davis" keep their first
 * word. Case does not count: the keys are lower case, and a key must give itself again.
 */
function isLatinArticle(word: NameWord, next: NameWord | undefined, mention: string): boolean {
  if (!next) return false;
  const folded = bare(word.folded);
  const sun = LATIN_SUN_ARTICLE.exec(folded);
  if (!LATIN_ARTICLE.test(folded) && !(sun?.[1] && bare(next.folded).startsWith(sun[1])))
    return false;
  return folded === 'el' || new RegExp(`(?:^|\\s)${folded}-`, 'iu').test(mention);
}

/** The title of a word before a name, with what the mention normalizer adds: «للأستاذ» (for the …), "elostaz". */
function leadingTitle(word: string): PersonTitle | null {
  const direct = leadingTitleOf(word, 'mention');
  if (direct) return direct;
  const toThe = /^لل(.+)$/u.exec(word)?.[1];
  if (toThe) return leadingTitleOf(`ال${toThe}`, 'mention');
  const joined = /^(?:el|al)(.+)$/.exec(word)?.[1];
  return joined ? leadingTitleOf(joined, 'mention') : null;
}

/** "ياحسن" is rarely meant, but "يااحمد" and "ياعم" are: the vocative glued to a title or to a name in «ا». */
function gluedVocative(word: string): { title: PersonTitle | null; rest: string } | null {
  const rest = /^يا(\p{Script=Arabic}+)$/u.exec(word)?.[1];
  if (!rest) return null;
  const title = leadingTitleOf(rest, 'mention');
  if (title) return { title, rest };
  return rest.startsWith('ا') && [...rest].length >= MIN_BARE ? { title: null, rest } : null;
}

/**
 * Normalizes a person mention (E2 F2.6 Behavior 3). Strips, and reports, the vocative ("يا", "ya", glued "ياعم"), the
 * titles before the name (أستاذ، الأستاذ، أ.، دكتور، د/، باشمهندس، م.، حاج، الحجة، مدام، طنط، عم، الواد، البت، الأسطى،
 * يسطا، المعلم، شيخ، كابتن, "Mr", "Dr.", "Eng", "ya 3am", "el 7ag", "el ostaz") and after it (باشا، بيه، هانم، أفندي),
 * and the qualifier ("بتاع المخزن", "من البنك", "اللي في الشركة"). A kunya is part of the name ("أبو علي"). The name folds
 * with `normalizePersonName` (Franco digits, Latin spellings), and `bareKey` drops its leading article. A mention that
 * is only a title keeps it as its name ("يا دكتور" → «دكتور»), as `normalizePersonName` does.
 */
export function normalizeMention(mention: string): PersonMention {
  const all = nameWords(mention);
  const titles: PersonTitle[] = [];
  let vocative = false;
  let start = 0;
  let first: NameWord | undefined = all[0];

  // Before the name: vocatives and titles, in any order, as long as a word is left for the name.
  while (first) {
    const word = bare(first.folded);
    const glued = gluedVocative(word);
    if (glued && !glued.title) {
      // "يااحمد": the rest of the word is the name.
      vocative = true;
      first = { raw: glued.rest, folded: glued.rest };
      break;
    }
    if (start === all.length - 1) {
      // The last word is the name, even a title ("يا دكتور"); a lone "يا" names no one.
      if (isVocative(word, 'mention')) {
        vocative = true;
        first = undefined;
      }
      break;
    }
    const title = leadingTitle(first.folded) ?? VOCATIVE_TITLES[word] ?? null;
    if (isVocative(word, 'mention') || word in VOCATIVE_TITLES || glued) vocative = true;
    if (title) titles.push(title);
    if (glued?.title) titles.push(glued.title);
    if (title || glued || isVocative(word, 'mention')) {
      start += 1;
    } else if (
      isLatinArticle(first, all[start + 1], mention) &&
      leadingTitle(bare(all[start + 1]?.folded ?? ''))
    ) {
      // "el 7ag Mahmoud", "el ostaz Hassan": the title, with its article.
      titles.push(leadingTitle(bare(all[start + 1]?.folded ?? '')) as PersonTitle);
      start += 2;
    } else {
      break;
    }
    first = all[start];
  }
  const words = first ? [first, ...all.slice(start + 1)] : [];

  // After the name: a qualifier, then titles.
  const at = words.findIndex(
    (word, index) =>
      index > 0 && (QUALIFIERS.has(bare(word.folded)) || POSSESSIVE.test(bare(word.folded))),
  );
  const named = at === -1 ? words : words.slice(0, at);
  const qualifier =
    at === -1
      ? ''
      : normalizeArabic(
          words
            .slice(at + 1)
            .map((word) => word.raw)
            .join(' '),
        );
  const trailing: PersonTitle[] = [];
  let end = named.length;
  for (
    let title = trailingTitleOf(bare(named[end - 1]?.folded ?? ''), 'mention');
    end > 1 && title;
  ) {
    trailing.unshift(title);
    end -= 1;
    title = trailingTitleOf(bare(named[end - 1]?.folded ?? ''), 'mention');
  }
  const nameWordsLeft = named.slice(0, end);
  // A name that is only a title ("يا دكتور") keeps it, and reports it.
  const only =
    nameWordsLeft.length === 1 ? leadingTitle(bare(nameWordsLeft[0]?.folded ?? '')) : null;
  if (only) titles.push(only);

  const name = nameWordsLeft
    .map((word) => word.raw)
    .filter(Boolean)
    .join(' ');
  const key = normalizePersonName(name);
  const bareKey = normalizePersonName(withoutLeadingArticle(nameWordsLeft, mention)) || key;
  return {
    name,
    key,
    bareKey,
    keys: [...new Set([key, bareKey])].filter(Boolean),
    titles: [...titles, ...trailing],
    vocative,
    qualifier: qualifier || null,
    script: detectScript(name),
  };
}

/** The words of a name as text, without the article of the first word: Arabic «ال» or a Latin "el", "es", "an". */
function withoutLeadingArticle(words: readonly NameWord[], mention: string): string {
  const [head, ...rest] = words;
  if (!head) return '';
  if (rest.length > 0 && isLatinArticle(head, rest[0], mention)) {
    return rest.map((word) => word.raw).join(' ');
  }
  const folded = bare(head.folded);
  const stripped = withoutArticle(folded);
  return [stripped === folded ? head.raw : stripped, ...rest.map((word) => word.raw)].join(' ');
}
