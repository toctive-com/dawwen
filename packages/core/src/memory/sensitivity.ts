// SPDX-License-Identifier: AGPL-3.0-only
// Which facts about a person are sensitive: health, religion and politics (E3 F3.6 Behavior 4a layer 1, 03-ai §5.3 rule 8,
// D-052, D-090). This is the one filter of fact suggestions: the F3.6 writer drops what it flags before insert
// (T3.6-07), and the person page never shows a suggestion it flags (F4.4-AC8), so the two cannot disagree. The
// lexicon is in core, not in packages/i18n as 03-ai §5.3 rule 8 says, because i18n imports core and core imports no
// other package, while the commands of core (`memory.accept`, `memory.edit`) must run the check. It grows from the misses
// of the `facts.sensitivity` eval slice (packages/ai/prompts/facts.sensitivity/fixtures). `combineSensitivity` adds the
// structured model pass (layer 2, T3.6-13), which may only make the answer stricter.
import { normalizeArabic } from '../text/normalize.js';

export const SENSITIVE_CATEGORIES = ['health', 'religion', 'politics'] as const;
export type SensitiveCategory = (typeof SENSITIVE_CATEGORIES)[number];

/**
 * Arabic (Egyptian and MSA), English and Franco terms, as people write them; they are folded once like the text. A word
 * with another meaning too («سكر» in coffee) stays when the sensitive one is common: the check fails closed, and a
 * missed sensitive fact costs more than a suggestion that is not made. Words that are mostly something else («حاج» the
 * title, «عمره» his age, «اخوان» brothers, «معارض» exhibitions, «دين» a debt) are only in
 * phrases, with the article («الإخوان»), spelled with «ة» («عمرة», see `MARBUTA_ONLY`) or left out.
 */
export const SENSITIVE_LEXICON: Readonly<Record<SensitiveCategory, readonly string[]>> = {
  health: [
    // Arabic
    'مرض',
    'مرضى',
    'أمراض',
    'مرضت',
    'اتعالج',
    'صحة',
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
    // From the misses of the facts.sensitivity eval slice (T3.6-13): not «عملية», «دعامة» or «فيروس» alone, which are mostly work.
    'أنسولين',
    'إنسولين',
    'غسيل كلى',
    'بيغسل كلى',
    'ضغط الدم',
    'قسطرة',
    'دعامة في القلب',
    'عملية في القلب',
    'داخل على عملية',
    'داخلة على عملية',
    'العناية المركزة',
    'بخاخة',
    'حساسية صدر',
    'ربو',
    'غضروف',
    'إدمان',
    'مدمن',
    // English
    'sick',
    'ill',
    'illness',
    'disease',
    'covid',
    'stroke',
    'heart attack',
    'psychiatrist',
    'psychiatric',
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
    // From the misses of the facts.sensitivity eval slice (T3.6-13): English.
    'insulin',
    'dialysis',
    'asthma',
    'addiction',
    'rehab',
    // Franco
    '3ayan',
    '3ayana',
    '3ayyan',
    '3aian',
    'mosta4fa',
    'mared',
    'marid',
    'mareed',
    'sokkar',
    'sokar',
    'mostashfa',
    '3elag',
    '3laag',
    'beyet3alag',
    // From the misses of the facts.sensitivity eval slice (T3.6-13): Franco.
    'dawa',
    'insolin',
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
    'مساجد',
    'كنايس',
    'رمضان',
    'عمل عمرة',
    'بيطلع عمرة',
    'إسلام',
    'إسلامي',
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
    // From the misses of the facts.sensitivity eval slice (T3.6-13): not «ملتزم» (on time), «دير» (mind) or «مذهب» (gilded).
    'صلوات',
    'زكاة',
    'خلوة',
    'الأراضي المقدسة',
    'كتاب الله',
    'religion',
    'religious',
    'islam',
    'islamic',
    'catholic',
    'orthodox',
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
    // From the misses of the facts.sensitivity eval slice (T3.6-13): English.
    'halal',
    'pork',
    'bey2sally',
    'beysally',
    'beysalli',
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
    'الإخوان',
    'انتخب',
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
    // From the misses of the facts.sensitivity eval slice (T3.6-13): not «رابعة» (fourth grade), «الريس» (the boss) or «مرشح» (for a promotion).
    'مظاهرة',
    'مظاهرات',
    'معتقل',
    'فلول',
    'ثورة',
    'استفتاء',
    'برلمان',
    'البرلمان',
    'مجلس النواب',
    'نزل التحرير',
    'politics',
    'political',
    'election',
    'elections',
    'voted',
    'vote',
    'brotherhood',
    'islamist',
    'leftist',
    'communist',
    'regime',
    // From the misses of the facts.sensitivity eval slice (T3.6-13): English.
    'opposition',
    'protest',
    'referendum',
    'parliament',
    'ekhwan',
    'ekhwany',
    'ikhwani',
    'ikhwan',
    'seyasa',
    'siyasa',
    'sayasy',
    'hezb',
    'intikhabat',
    'entkhabat',
  ],
};

/**
 * Terms that only count when written with «ة»: folded, «عمرة» (the pilgrimage) is «عمره» (his age). Said as part of a
 * phrase («بيعمل عمره») they are in the lexicon with either spelling.
 */
const MARBUTA_ONLY: Readonly<Record<string, SensitiveCategory>> = { عمرة: 'religion' };

/** Letters that Arabic joins to the front of a word: «و», «ب», «ف», «ل», «ك» and the article, longest first. */
const PREFIXES = ['وبال', 'وال', 'بال', 'فال', 'كال', 'لل', 'ال', 'و', 'ف', 'ب', 'ل'];
/**
 * Endings that Arabic joins to a word, folded (ة is ه): pronouns («علاجه», «أدويتها»), sound plurals («مسلمين»,
 * «عمليات») and the plural of verbs («بيصلوا», «انتخبوا»). Longest first. «ه» alone is stripped only when the text
 * wrote «ه», not «ة»: «الجامعة» is a university, not «جامع» with a pronoun.
 */
const ARABIC_ENDINGS = ['تهم', 'تها', 'هم', 'ها', 'ته', 'ين', 'ات', 'ون', 'وا', 'ه'];
/** English endings, longest first: «hospitalized», «sickness», «churches», «voting», «prayers». */
const ENGLISH_ENDINGS = ['ized', 'ness', 'ing', 'es', 'ed', 's'];
/** The shortest stem an ending leaves: shorter ones are other words. */
const STEM_MIN = 3;

const ARABIC_LETTER = /\p{Script=Arabic}/u;
/** A word of the text: letters and digits (Franco writes ع as 3). */
const WORD = /[\p{L}\p{N}]+/gu;
const MARKS = /[\u064B-\u065F\u0670\u0640]/g;

/** The words of a text as written, without harakat and tatweel: «ة» is still there. */
const rawWordsOf = (text: string): string[] =>
  text.normalize('NFKC').toLowerCase().replace(MARKS, '').match(WORD) ?? [];

/**
 * Franco and English spellings of one sound, folded the same way on both sides: «4» is «sh», y is i, u is o, and a
 * doubled letter is one («3ayyan», «3aian» and «3ayan» meet).
 */
const latinKey = (word: string): string =>
  word
    .replaceAll('4', 'sh')
    .replaceAll('ee', 'i')
    .replaceAll('oo', 'o')
    .replaceAll('y', 'i')
    .replaceAll('u', 'o')
    .replace(/(.)\1+/g, '$1');

/** A folded Arabic word without each ending, with the letter that the ending replaced where Arabic drops one. */
function arabicStems(word: string, pronounHa: boolean): string[] {
  const stems: string[] = [];
  for (const ending of ARABIC_ENDINGS) {
    if (!word.endsWith(ending) || (ending === 'ه' && !pronounHa)) continue;
    const stem = word.slice(0, -ending.length);
    if (stem.length < STEM_MIN) continue;
    stems.push(stem);
    // «أدويته» ← «أدوية», «عمليات» ← «عملية»: the ة of the word comes back.
    if (ending.startsWith('ت') || ending === 'ات') stems.push(`${stem}ه`);
    // «بيصلوا» ← «بيصلي»: a verb ending in ي loses it before وا.
    if (ending === 'وا' || ending === 'ون') stems.push(`${stem}ي`);
    // «دواؤه» ← «دواء»: folded, the hamza's seat is left.
    if (stem.endsWith('او')) stems.push(stem.slice(0, -1));
  }
  return stems;
}

/** Every form of a word of the text that the lexicon may hold, folded. */
function formsOf(raw: string): string[] {
  const word = normalizeArabic(raw);
  if (!ARABIC_LETTER.test(word)) {
    const stems = [word];
    for (const ending of ENGLISH_ENDINGS) {
      if (word.endsWith(ending) && word.length - ending.length >= STEM_MIN) {
        const stem = word.slice(0, -ending.length);
        // «voting» ← «vote».
        stems.push(stem, `${stem}e`);
      }
    }
    return stems.map(latinKey);
  }
  const bare = [word];
  for (const prefix of PREFIXES) {
    if (word.startsWith(prefix) && word.length - prefix.length >= 2) {
      bare.push(word.slice(prefix.length));
    }
  }
  const pronounHa = !raw.endsWith('ة');
  return bare.flatMap((form) => [form, ...arabicStems(form, pronounHa)]);
}

/** The word without its longest prefix, when that leaves two letters: «والضغط» → «ضغط». */
function withoutPrefix(word: string): string {
  const prefix = PREFIXES.find((p) => word.startsWith(p) && word.length - p.length >= 2);
  return prefix ? word.slice(prefix.length) : word;
}

/** The key of a lexicon term or of a word of the text that needs no ending stripped. */
const keyOf = (word: string): string => (ARABIC_LETTER.test(word) ? word : latinKey(word));

interface Folded {
  words: ReadonlySet<string>;
  /** Phrases, as keys joined by one space, each with a space on both ends. */
  phrases: readonly string[];
}

function fold(terms: readonly string[]): Folded {
  const folded = terms.map((term) => rawWordsOf(term).map(normalizeArabic).map(keyOf).join(' '));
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

/**
 * The sensitive categories that a fact's text names, in the order of `SENSITIVE_CATEGORIES`. Empty: none found. Whole
 * words only, in any of their forms: a term inside another word («سكرتير») is no match.
 */
export function sensitiveCategoriesOf(text: string): SensitiveCategory[] {
  const raws = rawWordsOf(text);
  const forms = raws.map(formsOf);
  // Phrases match on the words as written and on the words without their prefixes: «والضغط» ends «عنده ضغط» too.
  const lines = [
    ` ${raws.map((raw) => keyOf(normalizeArabic(raw))).join(' ')} `,
    ` ${raws.map((raw) => keyOf(withoutPrefix(normalizeArabic(raw)))).join(' ')} `,
  ];
  const marbuta = new Set(
    raws.flatMap((raw) => {
      const category = MARBUTA_ONLY[raw] ?? MARBUTA_ONLY[withoutPrefix(raw)];
      return category ? [category] : [];
    }),
  );
  return SENSITIVE_CATEGORIES.filter((category) => {
    const { words: terms, phrases } = FOLDED[category];
    return (
      marbuta.has(category) ||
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

/** The answer of the structured model pass, layer 2 of F3.6 Behavior 4a (`facts.sensitivity`, or `facts[]` of `extract.items`). */
export const MODEL_SENSITIVITIES = ['none', 'sensitive', 'unsure'] as const;
export type ModelSensitivity = (typeof MODEL_SENSITIVITIES)[number];

/** Why layer 2 gave no answer. Each one counts as `sensitive` (fail closed). */
export const LAYER2_FAILURES = [
  'timeout',
  'refused',
  'bad_answer',
  'unavailable',
  'no_chain',
] as const;
export type Layer2Failure = (typeof LAYER2_FAILURES)[number];

/** What layer 2 said about a fact, or why it said nothing. */
export type Layer2Result =
  | {
      status: 'answered';
      sensitivity: ModelSensitivity;
      categories: readonly SensitiveCategory[];
    }
  | { status: 'failed'; reason: Layer2Failure };

/** Why a fact counts as sensitive, in the order of the check. */
export type SensitivityReason = 'lexicon' | 'model' | 'unsure' | 'failed';

export interface SensitivityVerdict {
  /** Store it `sensitive` (owner path) or drop it (suggestion path). */
  sensitive: boolean;
  /** Every category that either layer named, in the order of `SENSITIVE_CATEGORIES`. */
  categories: SensitiveCategory[];
  /** The categories of layer 1 alone. */
  lexicon: SensitiveCategory[];
  reasons: SensitivityReason[];
}

/**
 * The sensitivity check of F3.6 Behavior 4a: the stricter of the lexicon (layer 1) and the model pass (layer 2). A fact
 * is `normal` only when the lexicon finds nothing **and** the model answered `none` with no category. A model answer
 * never relaxes the lexicon; `unsure`, a category with `none`, and every failure (timeout, refusal, an answer outside
 * the schema, no model in the chain) count as sensitive. The same verdict serves both paths: the owner's instruction
 * and the person page store a sensitive fact `sensitive` (after a tap for the agent), and the suggestion writer drops it.
 */
export function combineSensitivity(text: string, layer2: Layer2Result): SensitivityVerdict {
  const lexicon = sensitiveCategoriesOf(text);
  const reasons: SensitivityReason[] = lexicon.length > 0 ? ['lexicon'] : [];
  const named = new Set<SensitiveCategory>(lexicon);
  if (layer2.status === 'failed') {
    reasons.push('failed');
  } else {
    for (const category of layer2.categories) named.add(category);
    if (layer2.sensitivity === 'unsure') reasons.push('unsure');
    else if (layer2.sensitivity === 'sensitive' || layer2.categories.length > 0) {
      reasons.push('model');
    }
  }
  return {
    sensitive: reasons.length > 0,
    categories: SENSITIVE_CATEGORIES.filter((category) => named.has(category)),
    lexicon,
    reasons,
  };
}

/** The `memory_facts.sensitivity` of a fact the owner stores (by instruction, after the tap, or typed on the person page). */
export const storedSensitivity = ({ sensitive }: SensitivityVerdict): 'normal' | 'sensitive' =>
  sensitive ? 'sensitive' : 'normal';
