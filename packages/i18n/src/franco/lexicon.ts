// SPDX-License-Identifier: AGPL-3.0-only
// The Egyptian Franco (Arabizi) lexicon of E2 F2.2 Behavior 2: Latin spellings of common Egyptian words, digit-free forms
// included ("ana mesh fady bokra"), with the Arabic form the renderer of Behavior 2a writes for them (T2.2-12). The
// detector (`./detect.ts`) reads it; the meaning guard (T2.2-05) and the D-065 title check reuse the detector.

/** One Egyptian word and its Franco spellings. */
export interface FrancoLexiconEntry {
  /** The Arabic form the renderer writes (F2.2 Behavior 2a (i)). */
  readonly arabic: string;
  /** Lower-case Latin spellings: letters, the digit letters and the apostrophe of `3'`. The first is the usual one. */
  readonly forms: readonly string[];
  /**
   * A short function word (`el`, `ana`, `w`): it counts toward the ≥ 2 Franco tokens of a span but never makes a span
   * alone. Digit-free forms of one or two letters, and forms that are also English words (`mesh`, `men`, `law`), are
   * weak too, whatever this says (`francoLexiconEntry`).
   */
  readonly weak?: boolean;
}

const word = (arabic: string, ...forms: string[]): FrancoLexiconEntry => ({ arabic, forms });
const weak = (arabic: string, ...forms: string[]): FrancoLexiconEntry => ({
  arabic,
  forms,
  weak: true,
});

/**
 * Grouped by kind. A spelling belongs to one entry only (the test checks it). Spellings with a digit letter are listed
 * when the renderer needs a fixed form for them; the detector finds the others by the digit-letter rule.
 */
export const FRANCO_LEXICON: readonly FrancoLexiconEntry[] = [
  // Pronouns
  weak('أنا', 'ana', 'ena'),
  weak('إنت', 'enta', 'inta', 'ent', 'enty'),
  weak('إنتي', 'enti', 'inti'),
  weak('هو', 'howa', 'huwa', 'hwa', 'houwa'),
  weak('هي', 'heya', 'hya', 'hiya', 'hia'),
  weak('إحنا', 'e7na', 'ehna', 'i7na', 'ihna'),
  weak('إنتوا', 'ento', 'entu', 'entom', 'intu'),
  weak('هما', 'homma', 'homa', 'huma'),
  // Negation
  word('مش', 'msh', 'mesh', 'mish', 'mosh', 'mush'),
  word('مفيش', 'mafeesh', 'mafish', 'mafesh', 'mfeesh', 'mfish', 'mafe4'),
  word('لأ', 'la2', 'laa', 'la2a'),
  // Articles, prepositions and conjunctions
  weak('الـ', 'el', 'il'),
  weak('لـ', 'l', 'le', 'lel', 'lil'),
  weak('بـ', 'b', 'bel', 'bil'),
  weak('و', 'w', 'we', 'wa'),
  weak('في', 'fe', 'fi', 'fy'),
  word('فيه', 'feeh', 'fih', 'feh'),
  word('على', '3ala', '3la', '3al', '3a', '3l', 'ala'),
  word('عن', '3an', 'an'),
  word('مع', 'm3', 'ma3', 'ma3a', 'm3a'),
  word('عند', '3and', '3nd', '3end'),
  word('عندي', '3andi', '3ndi', '3andy', '3ndy'),
  weak('من', 'men', 'min', 'mn'),
  word('لحد', 'le7ad', 'l7d', 'leghayet'),
  word('بتاع', 'bta3', 'beta3', 'btaa3', 'btaa'),
  word('بتاعة', 'bta3et', 'beta3et', 'bta3t', 'bta3a'),
  word('زي', 'zay', 'zy', 'zai', 'zayy'),
  word('قبل', 'abl', '2abl', 'qabl'),
  word('بعد', 'ba3d', 'b3d', 'baad'),
  word('عشان', '3shan', '3ashan', 'ashan', '3lshan', '3alashan', 'alashan', 'ashaan'),
  word('بينا', 'bina', 'beena', 'binna'),
  word('اللي', 'elly', 'elli', 'illi', 'ely'),
  weak('يا', 'ya'),
  word('ولا', 'wala', 'walla'),
  weak('لو', 'law', 'lw', 'lau'),
  word('لما', 'lamma', 'lma'),
  word('بس', 'bas', 'bs'),
  // Demonstratives
  weak('ده', 'da', 'dah', 'dh'),
  weak('دي', 'de', 'di', 'deh', 'dy', 'dee'),
  weak('دول', 'dol', 'dool', 'dowl'),
  word('كده', 'keda', 'kda', 'kida', 'kede', 'kedda'),
  word('هنا', 'hena', 'hna', 'henaa'),
  word('هناك', 'hnak', 'henak', 'hinak'),
  // Questions
  word('ليه', 'leh', 'leih', 'lih', 'leeh'),
  word('إزاي', 'ezay', 'ezzay', 'izay', 'ezai', 'ezzai'),
  word('إمتى', 'emta', 'imta', 'emata', 'amta'),
  word('فين', 'fein', 'fen', 'feen', 'fain'),
  word('مين', 'meen', 'mein'),
  weak('إيه', 'eh', 'eih', 'eah', 'eeh', 'ehh'),
  word('كام', 'kam', 'kaam'),
  // Time
  word('بكرة', 'bokra', 'bukra', 'bokrah', 'bkra', 'bokraa'),
  word('النهارده', 'naharda', 'ennaharda', 'elnaharda', 'enharda', 'nharda', 'nhrda', 'innaharda'),
  word('امبارح', 'embare7', 'imbare7', 'mbare7', 'embareh', 'embar7'),
  word('دلوقتي', 'delwa2ty', 'delwa2ti', 'dlwa2ty', 'dlw2ty', 'dilwa2ti', 'delwaqty', 'dlwqty'),
  word('بعدين', 'ba3den', 'ba3dein', 'badein', 'ba3deen', 'baaden'),
  word('لسه', 'lesa', 'lessa', 'lissa', 'lsa'),
  word('بدري', 'badry', 'badri', 'badree'),
  word('الصبح', 'sob7', 'sb7', 'elsob7', 'essob7', 'sobh'),
  word('بالليل', 'belleil', 'bellel', 'billeil', 'bel7leil'),
  word('ساعة', 'sa3a', 'saa'),
  word('دقيقة', 'de2i2a', 'd2i2a', 'dakika', 'de2ee2a'),
  word('أسبوع', 'esbo3', 'osbo3', 'asbo3', 'esboo3'),
  word('الجاي', 'elgay', 'elgai', 'eggay'),
  word('جاي', 'gay', 'gai', 'gaay'),
  word('يوم', 'youm', 'yom', 'yoom'),
  // Modals and needs
  word('لازم', 'lazem', 'lazm', 'lazim', 'laazem'),
  word('عايز', '3ayez', '3ayz', '3awez', '3awz', 'ayez', 'awez'),
  word('عايزة', '3ayza', '3awza', 'ayza'),
  word('عايزين', '3ayzeen', '3awzeen', '3ayzin'),
  word('ممكن', 'momken', 'mmkn', 'mumkin', 'momkn', 'mumken'),
  word('محتاج', 'm7tag', 'me7tag', 'mehtag', 'mi7tag'),
  word('محتاجة', 'm7taga', 'me7taga', 'mehtaga'),
  word('نفسي', 'nefsy', 'nfsy', 'nefsi'),
  // Verbs
  word('أعمل', 'a3mel', 'a3ml', 'e3mel', 'e3ml', 'a3mil'),
  word('أبعت', 'ab3at', 'ab3t', 'eb3at', 'eb3t'),
  word('ابعت', 'ib3at', 'ebaat'),
  word('أكلم', 'akallem', 'akalem', 'aklm', 'akalim', 'akallim'),
  word('نكلم', 'nekallem', 'nkalem', 'nkallem', 'nekalem'),
  word('كلم', 'kallem', 'kalem', 'kalm', 'kallim'),
  word('أقابل', 'a2abel', 'a2abl', 'aqabel'),
  word('نقابل', 'ne2abel', 'n2abel'),
  word('أشتري', 'ashtery', 'ashtri'),
  word('اشتري', 'eshtery', 'eshtri', 'eshteri'),
  word('هات', 'hat', 'haat'),
  word('هاتلي', 'hatly', 'hatli'),
  word('خد', '5od', 'khod', '5ud'),
  word('روح', 'roo7', 'ro7', 'rou7', 'rooh'),
  word('تعالى', 'ta3ala', 'ta3aly', 'taala'),
  word('استنى', 'estana', 'stana', 'stanna', 'estanna'),
  word('فكرني', 'fakkarny', 'fakarni', 'fakkarni', 'fakarny', 'fakrny'),
  word('شوف', 'shof', 'shoof', 'shouf', '4of'),
  word('قول', '2ol', 'ool', '2oul'),
  word('خلاص', '5alas', 'khalas', '5las', '5ls', 'khalaas'),
  word('خلصت', '5alast', 'khalast', '5lst'),
  word('عارف', '3aref', '3arf', 'aref', 'aaref'),
  word('عارفة', '3arfa', 'arfa'),
  word('فاكر', 'faker', 'fakr', 'faaker'),
  word('عمل', '3amal', '3mal'),
  word('قال', '2al', 'aal'),
  word('بيقول', 'bey2ol', 'by2ol', 'beyool'),
  word('نسيت', 'neseet', 'nsit', 'nseet'),
  word('افتكر', 'eftekr', 'efteker', 'eftkr'),
  word('هيجي', 'haygy', 'hayegy', 'hayeegy'),
  word('رايح', 'rayeh', 'raye7', 'ray7'),
  word('خلي', '5aly', 'khaly', '5alli', 'khalli'),
  word('مستني', 'mestany', 'mstny', 'mestanny', 'mistanni'),
  // Words of the day
  word('يعني', 'ya3ni', 'ye3ni', 'y3ni', 'yani', 'ya3ny'),
  word('طيب', 'tayeb', 'tyb', 'tayb', 'tayyeb'),
  word('طب', 'tab', 'tb'),
  word('ماشي', 'mashy', 'mashi', 'mshy', 'mashee'),
  word('تمام', 'tamam', 'tmam', 'tamaam'),
  word('أيوه', 'aywa', 'aiwa', 'aywah', 'ywa', 'aywaa'),
  weak('آه', 'ah', 'aah', 'aha'),
  word('أكيد', 'akeed', 'akid', 'akiid'),
  word('برضو', 'bardo', 'brdo', 'bardu', 'bardoo', 'bardou'),
  word('كمان', 'kaman', 'kman', 'kamaan'),
  word('خالص', '5ales', 'khales', '5als'),
  word('أوي', 'awy', 'awi', '2awy', '2awi', 'awee'),
  word('جدا', 'gedan', 'gdn', 'giddan', 'gedn'),
  word('شوية', 'shwaya', 'shwya', 'showaya', 'shewaya', 'shwayya'),
  word('كتير', 'kteer', 'kter', 'kitir', 'ktir', 'keteer'),
  word('حاجة', '7aga', 'haga', '7aja', '7aaga'),
  word('حاجات', '7agat', 'hagat', '7ajat'),
  word('حلو', '7elw', 'helw', '7lw'),
  word('حلوة', '7elwa', 'helwa'),
  word('وحش', 'we7esh', 'w7esh', 'wehesh'),
  word('كويس', 'kwayes', 'kwys', 'kwayis', 'kowayes', 'kwayyes'),
  word('كويسة', 'kwayesa', 'kwysa', 'kwayysa'),
  word('مشكلة', 'moshkla', 'mo4kla', 'moshkela', 'mshkla', 'meshkla', 'mushkila'),
  word('شغل', "sho3'l", 'shoghl', 'shoghol', "sh3'l", 'shogl'),
  word('فلوس', 'felous', 'flos', 'feloos', 'flous'),
  word('معلش', 'ma3lesh', 'm3lsh', 'maalesh', 'ma3lsh', 'm3lesh'),
  word('إن شاء الله', 'inshallah', 'insha2allah', 'enshallah', 'inshaallah'),
  word('الحمد لله', 'el7amdolelah', 'alhamdulillah', 'hamdella', '7amdella', 'el7mdllah'),
  word('يلا', 'yalla', 'yala', 'yallah', 'yallaa'),
  word('حبيبي', '7abibi', 'habibi', '7abiby', 'habiby'),
  word('كل', 'kol', 'koll', 'kull'),
  word('حد', '7ad', 'had'),
  word('واحد', 'wa7ed', 'wahed', 'wa7d'),
  word('واحدة', 'wa7da', 'wahda'),
  word('اتنين', 'etnein', 'etneen', 'itnein', 'etnin'),
  word('تلاتة', 'talata', 'tlata', 'talat'),
  word('فاضي', 'fady', 'fadi', 'fadee', 'fa4y'),
  word('مشغول', 'mashghool', "mash3'ool", 'mash8ool', 'mashghol', 'mshghol'),
  word('تعبان', 'ta3ban', 'taaban', 't3ban'),
  word('موضوع', 'mawdoo3', 'mawdo3', 'mawdou3', 'mwdo3'),
  word('رد', 'rod', 'radd'),
  word('عربية', '3arabeya', 'arabeya', '3rbya'),
  word('البيت', 'elbeit', 'elbet', 'elbeet'),
  word('بيت', 'beit', 'bet', 'beet'),
];
