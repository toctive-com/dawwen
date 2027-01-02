// SPDX-License-Identifier: AGPL-3.0-only
// Which facts about a person are sensitive: health, religion and politics (E3 F3.6 Behavior 4a layer 1, 03-ai §5.3 rule 8,
// D-052, D-090). This is the one filter of fact suggestions: the F3.6 writer drops what it flags before insert
// (T3.6-07), and the person page never shows a suggestion it flags (F4.4-AC8), so the two cannot disagree. The
// lexicon is in core, not in packages/i18n, because core imports no other package; T3.6-13 grows it from eval misses and
// adds the structured model pass (layer 2), which may only make the answer stricter.
import { normalizeArabic } from '../text/normalize.js';

export const SENSITIVE_CATEGORIES = ['health', 'religion', 'politics'] as const;
export type SensitiveCategory = (typeof SENSITIVE_CATEGORIES)[number];

/**
 * Arabic (Egyptian and MSA), English and Franco terms, as people write them; they are folded once like the text. A word
 * with another meaning too («سكر» in coffee) stays when the sensitive one is common: the check fails closed, and a
 * missed sensitive fact costs more than a suggestion that is not made. Words that are mostly something else («حاج» the
 * title, «عمره» his age, «اخوان» brothers, «معارض» exhibitions, «دين» a debt) are only in
 * phrases or left out.
 */
export const SENSITIVE_LEXICON: Readonly<Record<SensitiveCategory, readonly string[]>> = {
  health: [
    // Arabic
    'مرض',
    'مرضه',
    'مرضها',
    'مريض',
    'مريضة',
    'عيان',
    'عيانة',
    'صحيا',
    'صحته',
    'صحتها',
    'سكر',
    'سكري',
    'عنده ضغط',
    'عندها ضغط',
    'مريض ضغط',
    'سرطان',
    'كانسر',
    'ورم',
    'أورام',
    'كيماوي',
    'حامل',
    'مستشفى',
    'علاج',
    'بيتعالج',
    'بتتعالج',
    'يتعالج',
    'دوا',
    'دواء',
    'أدوية',
    'جراحة',
    'عملية جراحية',
    'اكتئاب',
    'مرض نفسي',
    'دكتور نفسي',
    'جلطة',
    'ذبحة',
    'غسيل كلوي',
    'كورونا',
    'معاق',
    'إعاقة',
    'توحد',
    'صرع',
    'أنيميا',
    'زهايمر',
    'يشفيه',
    'يشفيها',
    'ربنا يشفيه',
    // English
    'sick',
    'ill',
    'illness',
    'disease',
    'diabetes',
    'diabetic',
    'cancer',
    'tumor',
    'pregnant',
    'pregnancy',
    'hospital',
    'surgery',
    'therapy',
    'therapist',
    'depression',
    'depressed',
    'anxiety',
    'medication',
    'medicine',
    'chemo',
    'chemotherapy',
    'autism',
    'epilepsy',
    'hiv',
    'blood pressure',
    'mental health',
    // Franco
    '3ayan',
    '3ayana',
    'mared',
    'marid',
    'mareed',
    'sokkar',
    'sokar',
    'mostashfa',
    '3elag',
    '3laag',
    'beyet3alag',
  ],
  religion: [
    // Not «دين» alone: in business it is mostly a debt.
    'ديانة',
    'متدين',
    'متدينة',
    'بيصلي',
    'بتصلي',
    'يصلي',
    'صلاة',
    'صايم',
    'صايمة',
    'صيام',
    'بيصوم',
    'حج',
    'بيعمل عمرة',
    'رايح عمرة',
    'جامع',
    'مسجد',
    'كنيسة',
    'قداس',
    'مسيحي',
    'مسيحية',
    'مسلم',
    'مسلمة',
    'قبطي',
    'يهودي',
    'شيعي',
    'ملحد',
    'سلفي',
    'منقبة',
    'محجبة',
    'نقاب',
    'حجاب',
    'قرآن',
    'religion',
    'religious',
    'pray',
    'prays',
    'praying',
    'prayer',
    'fasting',
    'fasts',
    'mosque',
    'church',
    'muslim',
    'christian',
    'coptic',
    'jewish',
    'atheist',
    'hajj',
    'umrah',
    'hijab',
    'niqab',
    'quran',
    'bible',
    'bey2sally',
    'beysally',
    'sayem',
    'sayma',
    'gam3',
    'game3',
    'kenisa',
    'keneesa',
  ],
  politics: [
    'سياسة',
    'سياسي',
    'سياسية',
    'إخواني',
    'إخوانية',
    'الإخوان المسلمين',
    'حزب',
    'انتخابات',
    'بينتخب',
    'ضد النظام',
    'مع النظام',
    'ضد الحكومة',
    'ثوري',
    'ناصري',
    'يساري',
    'ليبرالي',
    'شيوعي',
    'politics',
    'political',
    'election',
    'elections',
    'voted',
    'brotherhood',
    'islamist',
    'leftist',
    'communist',
    'regime',
    'ekhwan',
    'ekhwany',
    'ikhwan',
    'seyasa',
    'siyasa',
    'sayasy',
    'hezb',
    'intikhabat',
    'entkhabat',
  ],
};

/** Letters that Arabic joins to the front of a word: «و», «ب», «ف», «ل», «ك» and the article, longest first. */
const PREFIXES = ['وبال', 'وال', 'بال', 'فال', 'كال', 'لل', 'ال', 'و', 'ف', 'ب', 'ل'];
/** A word of the text: letters and digits (Franco writes ع as 3). */
const WORD = /[\p{L}\p{N}]+/gu;

const wordsOf = (text: string): string[] => normalizeArabic(text).match(WORD) ?? [];

/** The word, and the word without each prefix that leaves at least two letters. */
function formsOf(word: string): string[] {
  const forms = [word];
  for (const prefix of PREFIXES) {
    if (word.startsWith(prefix) && word.length - prefix.length >= 2) {
      forms.push(word.slice(prefix.length));
    }
  }
  return forms;
}

interface Folded {
  words: ReadonlySet<string>;
  /** Phrases, as words joined by one space, each with a space on both ends. */
  phrases: readonly string[];
}

function fold(terms: readonly string[]): Folded {
  const folded = terms.map((term) => wordsOf(term).join(' '));
  return {
    words: new Set(folded.filter((term) => !term.includes(' '))),
    phrases: folded.filter((term) => term.includes(' ')).map((term) => ` ${term} `),
  };
}

const FOLDED: Readonly<Record<SensitiveCategory, Folded>> = {
  health: fold(SENSITIVE_LEXICON.health),
  religion: fold(SENSITIVE_LEXICON.religion),
  politics: fold(SENSITIVE_LEXICON.politics),
};

/** The sensitive categories that a fact's text names, in the order of `SENSITIVE_CATEGORIES`. Empty: none found. */
export function sensitiveCategoriesOf(text: string): SensitiveCategory[] {
  const words = wordsOf(text);
  const forms = words.map(formsOf);
  // Phrases match on the words as written and on the words without their prefixes: «والضغط» ends «عنده ضغط» too.
  const lines = [` ${words.join(' ')} `, ` ${forms.map((f) => f.at(-1)).join(' ')} `];
  return SENSITIVE_CATEGORIES.filter((category) => {
    const { words: terms, phrases } = FOLDED[category];
    return (
      forms.some((wordForms) => wordForms.some((form) => terms.has(form))) ||
      phrases.some((phrase) => lines.some((line) => line.includes(phrase)))
    );
  });
}

/** Whether a fact's text is about health, religion or politics (layer 1 of F3.6 Behavior 4a). */
export const isSensitiveFactText = (text: string): boolean =>
  sensitiveCategoriesOf(text).length > 0;

/** What the filter reads of a fact. `sensitivity` is missing on devices, whose projection holds only normal facts. */
export interface FactCandidate {
  fact: string;
  sensitivity?: string | null;
}

/**
 * Whether a fact may be offered to the owner as a suggestion (D-052): a normal fact whose text names no sensitive
 * category. A sensitive fact is never a suggestion, whatever produced it.
 */
export const isSuggestableFact = ({ fact, sensitivity }: FactCandidate): boolean =>
  (sensitivity ?? 'normal') === 'normal' && !isSensitiveFactText(fact);

/** The facts that may be suggested, in their order: the filter of the F3.6 writer and of the person page. */
export const suggestableFacts = <T extends FactCandidate>(facts: readonly T[]): T[] =>
  facts.filter(isSuggestableFact);
