// SPDX-License-Identifier: AGPL-3.0-only
// The alias variant generator of E2 F2.6 Behavior 5 (T2.6-02): when a person, workspace or project gets a name, the
// other ways the owner may write or say it. Arabic ↔ Latin ↔ Franco through the name table ("حسن" ↔ "Hassan", "Hasan",
// "7assan"), with and without the article «ال» / "El", and, for people, the nicknames of the lexicon ("محمد" → "حمادة",
// "ميدو"), at a low weight. Pure and deterministic: the server stores the result as `entity_aliases` rows with
// `source='pipeline'`, and every device and the server derive the same variants from the same name.
import type { z } from 'zod';
import type { aliasEntityTypeSchema } from '../enums.js';
import { NAME_SPELLINGS, type NameSpelling, NICKNAMES } from '../lexicon/names.js';
import { francoDigitsToArabic } from './franco-to-arabic.js';
import { ALIAS_MAX, aliasNormOf } from '../aliases.js';
import { normalizeMention, withoutArticle } from './mention.js';
import { normalizeArabic } from './normalize.js';
import { normalizePersonName } from './person-name.js';
import { type AliasScript, detectScript } from './script.js';

type AliasEntityType = z.infer<typeof aliasEntityTypeSchema>;

/** Why a variant exists: what the generator did to the name. */
export type AliasVariantKind = 'article' | 'transliteration' | 'spelling' | 'nickname';

/**
 * `entity_aliases.weight` of each kind. A name itself is 1. The same name in another script or without its article is
 * nearly as sure; a Franco word spelled letter by letter less so; a nickname is a guess, and one that several names share
 * ("ميدو") is a weak one, too weak to reach devices (`SYNCED_ALIAS_MIN_WEIGHT`).
 */
export const ALIAS_VARIANT_WEIGHTS = {
  article: 0.9,
  transliteration: 0.8,
  spelling: 0.5,
  nickname: 0.3,
  sharedNickname: 0.1,
} as const;

/** Devices get the aliases of at least this weight (02 §2.13 `entity_aliases`); routing on the server reads them all. */
export const SYNCED_ALIAS_MIN_WEIGHT = 0.2;

/** At most this many variants of one name, the strongest first, so that a long name cannot flood the table. */
export const MAX_ALIAS_VARIANTS = 16;

export interface AliasVariant {
  /** As it would be written: "Hassan", "7assan", "حمادة". */
  readonly alias: string;
  /** `aliasNormOf(entityType, alias)`: never the key of the name itself. */
  readonly alias_norm: string;
  readonly script: AliasScript;
  readonly weight: number;
  readonly kind: AliasVariantKind;
}

/** The key of an Arabic word in the table: folded, «عبد ال…» joined. */
const arabicKey = (word: string) => normalizeArabic(word).replace(/\s+/gu, '');
/** The key of a Latin or Franco word in the table: the spelling fold of person names ("Hasan", "Hassan" → "hasan"). */
const latinKey = (word: string) => normalizePersonName(word);

interface NameIndex {
  readonly arabic: ReadonlyMap<string, NameSpelling>;
  /** `null`: two names share the spelling, so it says neither. */
  readonly latin: ReadonlyMap<string, NameSpelling | null>;
}

const INDEX: NameIndex = (() => {
  const arabic = new Map<string, NameSpelling>();
  const latin = new Map<string, NameSpelling | null>();
  for (const entry of NAME_SPELLINGS) {
    arabic.set(arabicKey(entry.arabic), entry);
    for (const spelling of [...entry.latin, ...entry.franco]) {
      const key = latinKey(spelling);
      const known = latin.get(key);
      latin.set(key, known === undefined || known === entry ? entry : null);
    }
  }
  return { arabic, latin };
})();

/** Nicknames by the folded name, with the number of names that share each nickname. */
const NICKNAMES_OF: ReadonlyMap<string, readonly string[]> = new Map(
  Object.entries(NICKNAMES).map(([name, nicknames]) => [arabicKey(name), nicknames]),
);
const NICKNAME_SHARES: ReadonlyMap<string, number> = (() => {
  const shares = new Map<string, number>();
  for (const nicknames of Object.values(NICKNAMES)) {
    for (const nickname of nicknames) {
      const key = arabicKey(nickname);
      shares.set(key, (shares.get(key) ?? 0) + 1);
    }
  }
  return shares;
})();

/** One word of a name, read. */
interface Word {
  /** As typed, without the article that `article` reports. */
  readonly raw: string;
  readonly script: 'arab' | 'latn' | 'franco';
  /** The word had the article: «السيد», "El Sayed", "el-Nour". */
  readonly article: boolean;
  /** Its entry in the name table. */
  readonly entry?: NameSpelling;
  /** A Franco word outside the table, spelled in Arabic by the digit-letter map. */
  readonly spelled?: string;
}

const LATIN_ARTICLE = /^(?:el|al)$/iu;
const LATIN_ARTICLE_JOINED = /^(?:el|al)-(.+)$/iu;
const ARABIC_SCRIPT = /\p{Script=Arabic}/u;

function scriptOf(word: string): Word['script'] {
  if (ARABIC_SCRIPT.test(word)) return 'arab';
  return detectScript(word) === 'franco' ? 'franco' : 'latn';
}

/** The words of a name, each with its article and its entry in the table. */
function readWords(text: string): Word[] {
  const tokens = text.normalize('NFKC').split(/\s+/u).filter(Boolean);
  const words: Word[] = [];
  let article = false;
  for (let index = 0; index < tokens.length; index += 1) {
    let raw = tokens[index] ?? '';
    const next = tokens[index + 1];
    if (next !== undefined && LATIN_ARTICLE.test(raw)) {
      article = true;
      continue;
    }
    const joined = LATIN_ARTICLE_JOINED.exec(raw)?.[1];
    if (joined) {
      article = true;
      raw = joined;
    }
    const script = scriptOf(raw);
    if (script === 'arab') {
      const folded = normalizeArabic(raw);
      // «عبد الرحمن» is one name.
      if (folded === 'عبد' && next !== undefined && normalizeArabic(next).startsWith('ال')) {
        const entry = INDEX.arabic.get(arabicKey(folded + next));
        if (entry) {
          words.push({ raw: `${raw} ${next}`, script, article, entry });
          article = false;
          index += 1;
          continue;
        }
      }
      const whole = INDEX.arabic.get(arabicKey(folded));
      const bare = withoutArticle(folded);
      if (!whole && bare !== folded) {
        // «السيد»: the article, and the name after it.
        const entry = INDEX.arabic.get(arabicKey(bare));
        const rest = raw.replace(/^[اأإآ]ل/u, '');
        words.push({ raw: rest, script, article: true, ...(entry ? { entry } : {}) });
      } else {
        words.push({ raw, script, article, ...(whole ? { entry: whole } : {}) });
      }
    } else {
      const entry = INDEX.latin.get(latinKey(raw)) ?? undefined;
      const spelled = !entry && script === 'franco' ? francoDigitsToArabic(raw) : undefined;
      words.push({
        raw,
        script,
        article,
        ...(entry ? { entry } : {}),
        ...(spelled ? { spelled } : {}),
      });
    }
    article = false;
  }
  return words;
}

/** A rendering of the name: its text, and whether a word had to be spelled letter by letter. */
interface Rendering {
  readonly text: string;
  readonly spelled: boolean;
}

/** Which spelling of each word: the usual one, or the alternative `pick` of the word `at`. */
interface Choice {
  readonly at: number;
  readonly pick: number;
}

/** In Arabic letters; undefined when a Latin word has no Arabic form. */
function inArabic(words: readonly Word[], dropArticle: boolean): Rendering | undefined {
  let spelled = false;
  const parts: string[] = [];
  for (const [index, word] of words.entries()) {
    const arabic =
      word.entry?.arabic ?? word.spelled ?? (word.script === 'arab' ? word.raw : undefined);
    if (arabic === undefined) return undefined;
    if (word.spelled !== undefined && !word.entry) spelled = true;
    parts.push(word.article && !(dropArticle && index === 0) ? `ال${arabic}` : arabic);
  }
  return { text: parts.join(' '), spelled };
}

/** In Latin (`franco` false) or Franco letters; undefined when an Arabic word has no Latin form. */
function inLatin(
  words: readonly Word[],
  franco: boolean,
  dropArticle: boolean,
  choice?: Choice,
): Rendering | undefined {
  const parts: string[] = [];
  for (const [index, word] of words.entries()) {
    let latin: string | undefined;
    if (word.entry) {
      const spellings =
        franco && word.entry.franco.length > 0 ? word.entry.franco : word.entry.latin;
      latin = spellings[choice?.at === index ? choice.pick : 0];
    } else if (word.script !== 'arab') {
      latin = word.raw;
    }
    if (latin === undefined) return undefined;
    parts.push(word.article && !(dropArticle && index === 0) ? `El ${latin}` : latin);
  }
  return { text: parts.join(' '), spelled: false };
}

/** Every rendering of the words, as variants before the check against the name. */
function renderings(
  words: readonly Word[],
  isName: (text: string) => boolean,
): { text: string; kind: AliasVariantKind }[] {
  const found: { text: string; kind: AliasVariantKind }[] = [];
  const articleFirst = words[0]?.article === true;
  const kindOf = (rendering: Rendering): AliasVariantKind =>
    rendering.spelled ? 'spelling' : 'transliteration';
  const add = (render: (dropped: boolean) => Rendering | undefined) => {
    const full = render(false);
    if (full) found.push({ text: full.text, kind: kindOf(full) });
    if (!articleFirst) return;
    const bare = render(true);
    if (!bare) return;
    // Only the name itself without its article is an article variant; "7assan" of "Al Hassan" is a transliteration.
    const kind = full && !full.spelled && isName(full.text) ? 'article' : kindOf(bare);
    found.push({ text: bare.text, kind });
  };
  add((dropped) => inArabic(words, dropped));
  add((dropped) => inLatin(words, false, dropped));
  add((dropped) => inLatin(words, true, dropped));
  // The other spellings of each word, one word at a time ("Hasan", "7asan").
  for (const [at, word] of words.entries()) {
    if (!word.entry) continue;
    for (let pick = 1; pick < word.entry.latin.length; pick += 1) {
      const rendering = inLatin(words, false, false, { at, pick });
      if (rendering) found.push({ text: rendering.text, kind: 'transliteration' });
    }
    for (let pick = 1; pick < word.entry.franco.length; pick += 1) {
      const rendering = inLatin(words, true, false, { at, pick });
      if (rendering) found.push({ text: rendering.text, kind: 'transliteration' });
    }
  }
  return found;
}

/** The nicknames of a person's first name, in every script, at a low weight. */
function nicknames(words: readonly Word[]): { text: string; weight: number }[] {
  const first = words[0]?.entry;
  if (!first) return [];
  const list = NICKNAMES_OF.get(arabicKey(first.arabic)) ?? [];
  return list.flatMap((nickname) => {
    const weight =
      (NICKNAME_SHARES.get(arabicKey(nickname)) ?? 0) > 1
        ? ALIAS_VARIANT_WEIGHTS.sharedNickname
        : ALIAS_VARIANT_WEIGHTS.nickname;
    const entry = INDEX.arabic.get(arabicKey(nickname));
    const forms = entry
      ? [entry.arabic, ...entry.latin.slice(0, 1), ...entry.franco.slice(0, 1)]
      : [nickname];
    return forms.map((text) => ({ text, weight }));
  });
}

/**
 * The variants of one name of an entity (F2.6 Behavior 5), the strongest first, at most `MAX_ALIAS_VARIANTS`: the name
 * in the other scripts through the name table ("حسن" → "Hassan", "Hasan", "7assan"; "Hassan" → «حسن»; a Franco word
 * outside the table spelled by the digit-letter map), the name without its article («السيد» → «سيد», "El Nour" →
 * "Nour") and, for a one-word place or business name, with it («مطعم» → «المطعم»), and a person's nicknames by their
 * first name ("محمد" → "حمادة", "ميدو"). A person's titles and qualifier do not count («الحاج حسن» gives the variants of
 * «حسن»). A variant whose key (`aliasNorm`) is the name's own is no variant. Weights: `ALIAS_VARIANT_WEIGHTS`.
 */
export function aliasVariants(entityType: AliasEntityType, name: string): AliasVariant[] {
  const aliasNorm = (alias: string) => aliasNormOf(entityType, alias);
  const own = aliasNorm(name);
  if (own === '') return [];
  const person = entityType === 'person';
  const text = person ? normalizeMention(name).name || name : name;
  const words = readWords(text);
  if (words.length === 0) return [];
  const isName = (alias: string) => aliasNorm(alias) === own;

  const candidates: { text: string; weight: number; kind: AliasVariantKind }[] = renderings(
    words,
    isName,
  ).map(({ text: variant, kind }) => ({
    text: variant,
    kind,
    weight: ALIAS_VARIANT_WEIGHTS[kind],
  }));
  // «مطعم» is also said «المطعم»; a person's name does not take the article.
  const [only] = words;
  if (
    !person &&
    words.length === 1 &&
    only &&
    !only.article &&
    only.script === 'arab' &&
    // «الف», «الله»: an «ال» that is no article («withoutArticle» kept it) takes no second one.
    !normalizeArabic(only.raw).startsWith('ال')
  ) {
    candidates.push({
      text: `ال${only.raw}`,
      kind: 'article',
      weight: ALIAS_VARIANT_WEIGHTS.article,
    });
  }
  if (person) {
    for (const nickname of nicknames(words)) {
      candidates.push({ ...nickname, kind: 'nickname' });
    }
  }

  const byNorm = new Map<string, AliasVariant>();
  for (const candidate of candidates) {
    const alias = candidate.text.trim();
    if (alias === '' || [...alias].length > ALIAS_MAX) continue;
    const alias_norm = aliasNorm(alias);
    if (alias_norm === '' || alias_norm === own) continue;
    const known = byNorm.get(alias_norm);
    if (known && known.weight >= candidate.weight) continue;
    byNorm.set(alias_norm, {
      alias,
      alias_norm,
      script: detectScript(alias),
      weight: candidate.weight,
      kind: candidate.kind,
    });
  }
  return [...byNorm.values()].sort((a, b) => b.weight - a.weight).slice(0, MAX_ALIAS_VARIANTS);
}
