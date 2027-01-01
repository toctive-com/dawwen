// SPDX-License-Identifier: AGPL-3.0-only
// The transliteration table and nickname lexicon of the alias variant generator (E2 F2.6 Behavior 5, T2.6-02): how
// Egyptians write common names in Arabic, Latin and Franco letters, and the nicknames they call people by. Data only;
// `text/alias-variants.ts` turns it into `entity_aliases` rows.

/** One name in its three writings. */
export interface NameSpelling {
  /** As usually written in Arabic: "حسن", "عبدالرحمن" (the "عبد ال…" names joined). */
  readonly arabic: string;
  /** Latin spellings, the usual one first: "Hassan", "Hasan". */
  readonly latin: readonly string[];
  /** Franco spellings, the usual one first, for names whose letters need a digit (ح ع خ ق ء غ): "7assan". */
  readonly franco: readonly string[];
}

/** `[arabic, latin spellings, franco spellings]`, the usual spelling first. */
type Row = readonly [arabic: string, latin: readonly string[], franco?: readonly string[]];

const ROWS: readonly Row[] = [
  // Men.
  ['محمد', ['Mohamed', 'Mohammed', 'Muhammad'], ['Mo7amed']],
  ['أحمد', ['Ahmed', 'Ahmad'], ['A7med']],
  ['محمود', ['Mahmoud', 'Mahmood'], ['Ma7moud']],
  ['مصطفى', ['Mostafa', 'Mustafa']],
  ['حسن', ['Hassan', 'Hasan'], ['7assan', '7asan']],
  ['حسين', ['Hussein', 'Hossein'], ['7ussein', '7osein']],
  ['حسني', ['Hosny', 'Hosni'], ['7osny']],
  ['حسام', ['Hossam', 'Hosam'], ['7ossam']],
  ['خالد', ['Khaled', 'Khalid'], ['5aled']],
  ['طارق', ['Tarek', 'Tariq'], ['Tare2']],
  ['عمرو', ['Amr'], ['3amr']],
  ['علي', ['Ali', 'Aly'], ['3ali', '3aly']],
  ['عمر', ['Omar'], ['3omar']],
  ['أسامة', ['Osama', 'Usama']],
  ['يوسف', ['Youssef', 'Yousef']],
  ['إبراهيم', ['Ibrahim', 'Ebrahim']],
  ['إسماعيل', ['Ismail', 'Esmail'], ['Esma3il']],
  ['إسلام', ['Islam', 'Eslam']],
  ['إيهاب', ['Ihab', 'Ehab']],
  ['عماد', ['Emad', 'Imad'], ['3emad']],
  ['عصام', ['Essam', 'Issam'], ['3essam']],
  ['هشام', ['Hesham', 'Hisham']],
  ['شريف', ['Sherif', 'Sharif']],
  ['سيد', ['Sayed', 'Sayyed']],
  ['سعيد', ['Saeed', 'Said'], ['Sa3eed']],
  ['عادل', ['Adel'], ['3adel']],
  ['أيمن', ['Ayman']],
  ['نجيب', ['Naguib', 'Nagib']],
  ['يحيى', ['Yehia', 'Yahia'], ['Ya7ya']],
  ['زكريا', ['Zakaria']],
  ['رجب', ['Ragab']],
  ['كريم', ['Karim', 'Kareem']],
  ['سامح', ['Sameh'], ['Same7']],
  ['سمير', ['Samir', 'Sameer']],
  ['مجدي', ['Magdy', 'Magdi']],
  ['جمال', ['Gamal', 'Jamal']],
  ['نبيل', ['Nabil', 'Nabeel']],
  ['وليد', ['Walid', 'Waleed']],
  ['هاني', ['Hany', 'Hani']],
  ['رامي', ['Ramy', 'Rami']],
  ['تامر', ['Tamer']],
  ['شادي', ['Shady', 'Shadi']],
  ['أشرف', ['Ashraf']],
  ['منصور', ['Mansour']],
  ['ماجد', ['Maged']],
  ['زايد', ['Zayed']],
  ['صلاح', ['Salah'], ['Sala7']],
  ['فتحي', ['Fathy', 'Fathi']],
  ['رضا', ['Reda']],
  ['ياسر', ['Yasser', 'Yaser']],
  ['عبدالله', ['Abdallah', 'Abdullah'], ['3abdallah']],
  ['عبدالرحمن', ['Abdelrahman', 'Abdulrahman'], ['3abdelra7man']],
  ['عبدالعزيز', ['Abdelaziz', 'Abdulaziz'], ['3abdel3aziz']],
  ['عبدالحميد', ['Abdelhamid'], ['3abdel7amid']],
  // Women.
  ['فاطمة', ['Fatma', 'Fatima']],
  ['عائشة', ['Aisha'], ['3aisha']],
  ['مريم', ['Mariam', 'Maryam']],
  ['زينب', ['Zeinab', 'Zainab']],
  ['رانيا', ['Rania']],
  ['ريهام', ['Reham']],
  ['شيماء', ['Shaimaa', 'Shaima']],
  ['ياسمين', ['Yasmin', 'Yasmine']],
  ['هدى', ['Hoda', 'Huda']],
  ['منى', ['Mona']],
  ['نور', ['Nour', 'Noor']],
  ['سلوى', ['Salwa']],
  ['سارة', ['Sara', 'Sarah']],
  ['ندى', ['Nada']],
  ['هبة', ['Heba']],
  ['دينا', ['Dina']],
  ['مها', ['Maha']],
  ['أمل', ['Amal']],
  ['سلمى', ['Salma']],
  ['فريدة', ['Farida']],
  ['إيمان', ['Eman', 'Iman']],
  ['عزة', ['Azza'], ['3azza']],
  ['بسمة', ['Basma']],
  ['مروة', ['Marwa']],
  ['نهى', ['Noha']],
  ['رحاب', ['Rehab'], ['Re7ab']],
  ['حنان', ['Hanan'], ['7anan']],
  // Kunya words.
  ['أبو', ['Abu', 'Abo']],
  ['أم', ['Om', 'Umm']],
  // Nicknames, so that they render in every script too.
  ['حمادة', ['Hamada'], ['7amada']],
  ['ميدو', ['Mido']],
  ['ميمي', ['Mimi']],
  ['حمو', ['Hamo'], ['7amo']],
  ['حسونة', ['Hassouna'], ['7assouna']],
  ['هيما', ['Hima']],
  ['عبده', ['Abdo'], ['3abdo']],
  ['زوزو', ['Zozo']],
  ['كيمو', ['Kimo']],
  ['عزوز', ['Azzouz'], ['3azzouz']],
  ['حميدو', ['Hamido'], ['7amido']],
  ['بطة', ['Batta']],
  ['جو', ['Joe']],
];

export const NAME_SPELLINGS: readonly NameSpelling[] = ROWS.map(([arabic, latin, franco = []]) => ({
  arabic,
  latin,
  franco,
}));

/**
 * Nicknames by the Arabic name they shorten (F2.6 Behavior 5: "محمد" → "حمادة", "ميدو"; "مصطفى" → "ميمي"). A nickname
 * listed under two names ("ميدو" of محمد, أحمد and محمود) names none of them for sure.
 */
export const NICKNAMES: Readonly<Record<string, readonly string[]>> = {
  محمد: ['حمادة', 'ميدو', 'حمو'],
  أحمد: ['ميدو', 'حمادة'],
  محمود: ['ميدو', 'حودة'],
  مصطفى: ['ميمي'],
  مريم: ['ميمي'],
  حسن: ['حسونة'],
  إبراهيم: ['هيما'],
  عبدالرحمن: ['عبده'],
  عبدالله: ['عبده'],
  عبدالعزيز: ['عزوز'],
  عبدالحميد: ['حميدو'],
  زينب: ['زوزو'],
  كريم: ['كيمو'],
  فاطمة: ['بطة'],
  يوسف: ['جو'],
};
