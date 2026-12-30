// SPDX-License-Identifier: AGPL-3.0-only
// The titles people put around a name (E2 F2.6 Behavior 3, E4 F4.4 Behavior 2): "أستاذ حسن", "الواد حسن", "د. منى",
// "سلوى هانم", "Eng. Karim". One table for the name fold (`normalizePersonName`, `entity_aliases.alias_norm`) and the
// mention normalizer (`normalizeMention`), so both strip the same words. Each title has an id, so a resolver can tell
// "الواد حسن" from "أستاذ حسن" after both fold to «حسن» (F2.6 AC2).

/** The kind of a title. Masculine and feminine forms share one id: the gender is not a matching signal. */
export type PersonTitle =
  | 'ustaz'
  | 'mister'
  | 'engineer'
  | 'doctor'
  | 'professor'
  | 'hajj'
  | 'madam'
  | 'miss'
  | 'sitt'
  | 'aunt'
  | 'uncle'
  | 'abla'
  | 'boy'
  | 'girl'
  | 'usta'
  | 'moallem'
  | 'captain'
  | 'sheikh'
  | 'pasha'
  | 'bey'
  | 'hanem'
  | 'effendi';

interface TitleForms {
  /**
   * Folded as `normalizeArabic` folds them (lower case, أ → ا, ة → ه). These are part of `alias_norm`: adding or removing
   * one changes stored keys, so it needs a tested backfill of `entity_aliases.alias_norm` (02 §2.6).
   */
  readonly forms: readonly string[];
  /**
   * Spellings that only the mention normalizer strips. A spoken or typed mention ("ya osta Sayed", "يسطا حسن") may use
   * them freely; moving one to `forms` is the backfill above.
   */
  readonly mentionForms?: readonly string[];
}

/** Titles before a name. */
const LEADING: Readonly<Partial<Record<PersonTitle, TitleForms>>> = {
  ustaz: {
    forms: [
      'استاذ',
      'الاستاذ',
      'استاذه',
      'الاستاذه',
      'ostaz',
      'ostaza',
      'ostaaz',
      'ustaz',
      'ustaza',
      'ustadh',
    ],
    mentionForms: ['استاز', 'الاستاز', 'استازه', 'الاستازه'],
  },
  mister: { forms: ['مستر', 'mr', 'mister'] },
  engineer: {
    forms: [
      'مهندس',
      'المهندس',
      'مهندسه',
      'المهندسه',
      'باشمهندس',
      'الباشمهندس',
      'بشمهندس',
      'البشمهندس',
      'باشمهندسه',
      'eng',
      'engineer',
      'mohandes',
      'bashmohandes',
      'bashmohandis',
    ],
    mentionForms: [
      'بشمهندسه',
      'البشمهندسه',
      'الباشمهندسه',
      'bashmohandesa',
      'mohandesa',
      'bshmohandes',
    ],
  },
  doctor: {
    forms: ['دكتور', 'الدكتور', 'دكتوره', 'الدكتوره', 'dr', 'doctor', 'dktor'],
    mentionForms: ['دكطور', 'الدكطور', 'doktor', 'dktora', 'doctora'],
  },
  professor: { forms: ['prof', 'professor'], mentionForms: ['بروفيسور', 'البروفيسور'] },
  hajj: {
    forms: [
      'حاج',
      'الحاج',
      'حاجه',
      'الحاجه',
      'حج',
      'الحج',
      'حجه',
      'الحجه',
      'haj',
      'hajj',
      'hag',
      'hagg',
      'hajja',
      'hagga',
    ],
    mentionForms: ['7ag', '7agg', '7aga', '7agga', 'hajji', 'haja', 'haga'],
  },
  madam: {
    forms: ['مدام', 'المدام', 'mrs', 'ms', 'madam', 'madame', 'mme'],
    mentionForms: ['مادام', 'المادام'],
  },
  miss: { forms: ['انسه', 'الانسه', 'miss'] },
  sitt: { forms: ['ست', 'الست'], mentionForms: ['sett', 'sitt'] },
  aunt: { forms: ['طنط', 'tant', 'tante'], mentionForms: ['طانط', 'tunt'] },
  uncle: {
    forms: ['عم', 'عمو', '3am', '3amo', 'amo'],
    mentionForms: ['عمي', '3amm', '3amu', '3amy'],
  },
  abla: { forms: ['ابله', 'abla'] },
  boy: { forms: ['الواد'], mentionForms: ['واد', 'wad', 'elwad'] },
  girl: { forms: ['البت'], mentionForms: ['بت', 'bet', 'elbet'] },
  usta: {
    forms: ['اسطى', 'الاسطى', 'اسطي', 'الاسطي'],
    mentionForms: ['اسطا', 'الاسطا', 'osta', 'usta', 'ousta'],
  },
  moallem: {
    forms: ['المعلم', 'معلم'],
    mentionForms: ['المعلمه', 'معلمه', 'me3alem', 'm3alem', 'mo3alem'],
  },
  captain: { forms: ['كابتن', 'الكابتن', 'capt', 'captain'], mentionForms: ['kabten', 'captin'] },
  sheikh: {
    forms: ['شيخ', 'الشيخ', 'sheikh', 'shaikh'],
    mentionForms: ['شيخه', 'الشيخه', 'sheikha', 'sheekh', 'she5'],
  },
};

/** Titles after a name: "حسن باشا", "سلوى هانم". */
const TRAILING: Readonly<Partial<Record<PersonTitle, TitleForms>>> = {
  pasha: { forms: ['باشا', 'basha', 'pasha'] },
  bey: { forms: ['بيه', 'بك', 'bey', 'beh', 'bek'], mentionForms: ['beih', 'beek'] },
  hanem: { forms: ['هانم', 'hanem'], mentionForms: ['هانمه', 'hanim'] },
  effendi: { forms: ['افندي', 'afandi', 'effendi'], mentionForms: ['افندم', 'efendi', 'afandy'] },
};

/** The vocative "يا" before a name or a title: "يا حسن", "يا أستاذ حسن". Stripped like a title, but it is not one. */
const VOCATIVES: Readonly<Record<TitleScope, ReadonlySet<string>>> = {
  name: new Set(['يا', 'ya']),
  mention: new Set(['يا', 'ya', 'yaa', 'yah']),
};

/** Abbreviated titles, which count only with their dot or slash: "أ. حسن", "د/ منى", "م.كريم". */
const ABBREVIATED: Readonly<Record<string, PersonTitle>> = {
  ا: 'ustaz',
  م: 'engineer',
  د: 'doctor',
};

type Forms = ReadonlyMap<string, PersonTitle>;

const index = (
  table: Readonly<Partial<Record<PersonTitle, TitleForms>>>,
  withMentionForms: boolean,
): Forms => {
  const forms = new Map<string, PersonTitle>();
  for (const [title, entry] of Object.entries(table) as [PersonTitle, TitleForms][]) {
    const all = withMentionForms ? [...entry.forms, ...(entry.mentionForms ?? [])] : entry.forms;
    for (const form of all) forms.set(form, title);
  }
  return forms;
};

/** Which forms a lookup accepts: those of the stored name fold, or those plus the mention-only spellings. */
export type TitleScope = 'name' | 'mention';

const LEADING_FORMS: Readonly<Record<TitleScope, Forms>> = {
  name: index(LEADING, false),
  mention: index(LEADING, true),
};
const TRAILING_FORMS: Readonly<Record<TitleScope, Forms>> = {
  name: index(TRAILING, false),
  mention: index(TRAILING, true),
};

/** Whether a folded word is the vocative "يا" (or Franco "ya"). */
export const isVocative = (word: string, scope: TitleScope): boolean => VOCATIVES[scope].has(word);

/**
 * The title of a word that comes before a name, or `null`. The word is folded (`normalizeArabic`); an abbreviation keeps
 * its dot or slash ("ا.", "د/"), and only then do the one-letter forms count.
 */
export function leadingTitleOf(word: string, scope: TitleScope): PersonTitle | null {
  const abbreviation = /^(.+)[./]$/u.exec(word)?.[1];
  if (abbreviation !== undefined) {
    return ABBREVIATED[abbreviation] ?? LEADING_FORMS[scope].get(abbreviation) ?? null;
  }
  return LEADING_FORMS[scope].get(word) ?? null;
}

/** The title of a word that comes after a name ("باشا", "هانم"), or `null`. The word is folded and bare of signs. */
export function trailingTitleOf(word: string, scope: TitleScope): PersonTitle | null {
  return TRAILING_FORMS[scope].get(word) ?? null;
}
