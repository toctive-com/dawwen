// SPDX-License-Identifier: AGPL-3.0-only
// The meaning guard of F2.2 Behavior 4 with its real data (T2.2-05): the negation table of AC7, the protected classes
// and the self-correction rule of AC6, and the Franco and glossary folding.
import { NEGATION_EXCEPTIONS } from '@dawwen/i18n';
import { describe, expect, test } from 'vitest';
import { type MeaningGuardRequest, meaningGuard } from './meaning-guard.js';

const names = [
  { name: 'حسن', aliases: ['7assan', 'Hassan'] },
  { name: 'حسين', aliases: ['7ussein'] },
  { name: 'مطبخ زايد', aliases: ['Zayed Kitchen'] },
  { name: 'علي', aliases: ['3aly'] },
];
const vocabulary = [
  { term: 'meeting', variants: ['ميتنج', 'el meeting'] },
  { term: 'email', variants: ['إيميل', 'ايميل'] },
  { term: 'بص', variants: ['bos'] },
];

const guard = (request: Omit<MeaningGuardRequest, 'names' | 'vocabulary'>) =>
  meaningGuard({ names, vocabulary, ...request });

/** How many negation markers the guard counts in a text. */
const negationsIn = (text: string) =>
  guard({ raw: text, clean: 'تمام', replacements: [] }).negations.raw;

describe('negation counter (Behavior 4, AC7)', () => {
  /** ≥ 50 negated Egyptian verbs and pseudo-verbs: circumfix, free tokens and Franco. */
  const NEGATED = [
    // The circumfix ما…ش / م…ش on verbs.
    'ماعملتش',
    'معملتش',
    'مكلمتوش',
    'مبيردش',
    'مافهمتش',
    'مفهمتش',
    'مشفتش',
    'ماشفتهوش',
    'مارحتش',
    'مقلتلوش',
    'مكنتش',
    'مكانش',
    'ماكانش',
    'مبقاش',
    'ماجاش',
    'مابيجيش',
    'مبحبش',
    'مقدرتش',
    'معرفتش',
    'ماعرفش',
    'مايعرفش',
    'ميعرفوش',
    'مانمتش',
    'مخدتش',
    'مدفعتش',
    'مبعتش',
    'مابعتش',
    'مبعتلوش',
    'ماكلتش',
    'مشربتش',
    'مسمعتش',
    'مفتكرتش',
    'منسيتش',
    'مستنتش',
    'مكتبتش',
    'ملقتش',
    'مجبتش',
    'متصلتش',
    'مردتش',
    'ماقالش',
    'متقولش',
    'متنساش',
    'متتأخرش',
    'متعملش',
    'ماتروحش',
    'مهتمش',
    'مستاهلش',
    'مخلصتش',
    // Pseudo-verbs (عند، مع، لي).
    'معندوش',
    'معنديش',
    'معندناش',
    'معاهوش',
    'ماليش',
    'مليش',
    // With a conjunction in front.
    'وماعملتش',
    'فمبيردش',
    // Free tokens.
    'مش',
    'موش',
    'ومش',
    'مفيش',
    'مافيش',
    'محدش',
    'ماحدش',
    'لا',
    'لأ',
    'ولا',
    // Franco: free tokens and the ma…sh circumfix.
    'msh',
    'mesh',
    'mish',
    'mafeesh',
    'ma3maltsh',
    'mab3atsh',
    'makallemtosh',
  ];

  test('[F2.2-AC7] the table has at least 50 negated words', () => {
    expect(NEGATED.length).toBeGreaterThanOrEqual(50);
  });

  test.each(NEGATED)('[F2.2-AC7] «%s» is one negation', (word) => {
    expect(negationsIn(word)).toBe(1);
  });

  test('[F2.2-AC7] the table has at least 20 non-negated look-alikes', () => {
    expect(NEGATION_EXCEPTIONS.length).toBeGreaterThanOrEqual(20);
  });

  test.each(NEGATION_EXCEPTIONS)('[F2.2-AC7] «%s» is not a negation', (word) => {
    expect(negationsIn(word)).toBe(0);
  });

  test.each(['ومشمش', 'المشمش', 'ma3lesh', 'مشروع', 'مشغول', 'ماشي', 'mashy', 'عملت', 'معاك'])(
    '«%s» is not a negation either',
    (word) => {
      expect(negationsIn(word)).toBe(0);
    },
  );

  test('each word counts once, even when two rules match it (مفيش)', () => {
    expect(negationsIn('مفيش حد ومحدش رد ومكانش فيه مشمش')).toBe(3);
  });

  test.each([
    ['مش', 'المورد مش هيبعت الطلبية', 'المورد هيبعت الطلبية'],
    ['ماعملتش', 'أنا ماعملتش التقرير', 'أنا عملت التقرير'],
    ['مفيش', 'مفيش رد من المورد', 'فيه رد من المورد'],
    ['محدش', 'محدش رد عليا', 'حد رد عليا'],
    ['msh', 'msh hanla2y el sha7na', 'هنلاقي الشحنة'],
    ['ma3maltsh', 'ana ma3maltsh el report', 'أنا عملت الـ report'],
  ])('dropping «%s» rejects', (token, raw, clean) => {
    const verdict = guard({ raw, clean, replacements: [] });
    expect(verdict.accepted).toBe(false);
    expect(verdict.losses[0]?.class).toBe('negation');
    expect(verdict.negations.clean).toBeLessThan(verdict.negations.raw);
    expect(token).toBeTruthy();
  });

  test('a negation that changes form is kept: «ماعملتش» → «معملتش», msh → مش', () => {
    expect(
      guard({ raw: 'ماعملتش التقرير', clean: 'معملتش التقرير.', replacements: [] }).accepted,
    ).toBe(true);
    expect(guard({ raw: 'ana msh fady', clean: 'أنا مش فاضي', replacements: [] }).accepted).toBe(
      true,
    );
  });

  test('a negation listed as a spelling or filler replacement still rejects', () => {
    const verdict = guard({
      raw: 'المورد مش هيبعت',
      clean: 'المورد هيبعت',
      replacements: [{ raw: 'مش', clean: '', kind: 'filler' }],
    });
    expect(verdict.losses).toEqual([{ class: 'negation', token: 'مش' }]);
  });

  test('the «لا» of a self-correction is a marker, not a negation', () => {
    const verdict = guard({
      raw: 'نتقابل الساعة 5 لا 6',
      clean: 'نتقابل الساعة 6.',
      replacements: [{ raw: '5 لا 6', clean: '6', kind: 'self_correction' }],
    });
    expect(verdict).toMatchObject({ accepted: true, negations: { raw: 0, clean: 0 } });
  });

  test('a self-correction cannot drop a real negation', () => {
    const verdict = guard({
      raw: 'مش هروح… لا هروح',
      clean: 'هروح.',
      replacements: [{ raw: 'مش هروح… لا هروح', clean: 'هروح', kind: 'self_correction' }],
    });
    expect(verdict.accepted).toBe(false);
    expect(verdict.losses).toEqual([{ class: 'negation', token: 'مش' }]);
  });
});

describe('protected classes (Behavior 4)', () => {
  test.each([
    // [class, raw, clean, lost token]
    ['number', 'حول 3500 جنيه', 'حول 350 جنيه', '3500'],
    ['number', 'هات تلاتة كراتين', 'هات كراتين', 'تلاتة'],
    ['number', 'الطلب 2,750 جنيه', 'الطلب جنيه', '2,750'],
    ['number', 'الساعة 5 ونص', 'الساعة 5', 'ونص'],
    ['number', 'هبعت 3 و 3 عروض', 'هبعت 3 عروض', '3'],
    ['number', 'call Hassan at 5pm', 'call Hassan', '5pm'],
    ['time', 'هكلمه بكرة', 'هكلمه', 'بكرة'],
    ['time', 'نتقابل الأسبوع الجاي', 'نتقابل الأسبوع', 'الجاي'],
    ['time', 'هتوصل يوم السبت الضهر', 'هتوصل يوم السبت', 'الضهر'],
    ['time', 'هصلي بعد المغرب', 'هصلي', 'بعد المغرب'],
    ['time', 'نخلص النهارده', 'نخلص', 'النهارده'],
    ['time', 'msh hanla2y el sha7na abl el gom3a', 'مش هنلاقي الشحنة', 'el gom3a'],
    ['name', 'كلم حسن عن الفاتورة', 'كلم عن الفاتورة', 'حسن'],
    ['name', 'كلم 7assan', 'كلم', 'حسن'],
    ['name', 'ابعت لمطبخ زايد', 'ابعت', 'لمطبخ زايد'],
    ['name', 'review el B2B contract', 'review el contract', 'B2B'],
    ['name', 'ابعت لـ Ahmed الفاتورة', 'ابعت الفاتورة', 'Ahmed'],
    ['glossary', 'عصير بص خلص', 'عصير خلص', 'بص'],
    ['glossary', 'ابعت الإيميل', 'ابعت', 'الإيميل'],
  ])('losing a %s word rejects: %s → %s', (kind, raw, clean, token) => {
    const verdict = guard({ raw, clean, replacements: [] });
    expect(verdict.accepted).toBe(false);
    expect(verdict.losses).toContainEqual({ class: kind, token });
  });

  test.each([
    // Folding: the same word in another spelling, script or form is not an edit.
    ['هات تلاتة كراتين', 'هات 3 كراتين'],
    ['هبعت ٣ عروض', 'هبعت 3 عروض'],
    ['هكلمه بكره', 'هكلمه بكرة'],
    ['هكلمه bokra', 'هكلمه بكرة'],
    ['هتوصل يوم السبت', 'هتوصل السبت'],
    ['kallem 7assan', 'كلم حسن'],
    ['قابلت Hassan', 'قابلت حسن'],
    ['ابعت لحسن', 'ابعت لـ حسن'],
    ['ابعت الإيميل قبل الميتنج', 'ابعت الـ email قبل الـ meeting'],
    ['el meeting bokra', 'الـ meeting بكرة'],
    ['el meeting m3 el client', 'الـ meeting مع الـ client'],
    ['kallem 7assan bokra', 'كلم حسن بكره'],
    ['ana msh fady', 'انا مش فاضي'],
    ['عصير bos', 'عصير بص'],
    ['عندي call مع الـ supplier', 'عندي call مع الـ supplier.'],
    ['Call Hassan 5pm', 'Call Hassan 5pm'],
    ['ابعت لـ Zayed Kitchen', 'ابعت لمطبخ زايد'],
  ])('folded, nothing is lost: %s → %s', (raw, clean) => {
    expect(guard({ raw, clean, replacements: [] })).toMatchObject({ accepted: true, losses: [] });
  });

  test('a protected word may be added or reordered without a reject', () => {
    expect(guard({ raw: 'كلم حسن بكرة', clean: 'بكرة كلم حسن', replacements: [] }).accepted).toBe(
      true,
    );
  });

  test('losses come in raw-text order within a class and name the class', () => {
    const verdict = guard({ raw: 'حول 100 و 200 لحسن بكرة', clean: 'حول', replacements: [] });
    expect(verdict.losses.map(({ class: kind }) => kind)).toEqual([
      'number',
      'number',
      'time',
      'name',
    ]);
  });
});

describe('self_correction same-class rule (Behavior 4, AC6)', () => {
  const raw = 'بكرة… لا بعد بكرة هكلم 7assan عن الميتنج';
  const replacements = [
    { raw: 'بكرة… لا بعد بكرة', clean: 'بعد بكرة', kind: 'self_correction' },
    { raw: 'الميتنج', clean: 'الـ meeting', kind: 'glossary' },
  ];

  test('[F2.2-AC6] a self-correction that keeps a time word is accepted', () => {
    const verdict = guard({ raw, clean: 'بعد بكرة هكلّم حسن عن الـ meeting', replacements });
    expect(verdict).toMatchObject({ accepted: true, losses: [], unlocated: [] });
    expect(verdict.unexplained).toEqual({ removed: [], added: [] });
  });

  test('[F2.2-AC6] the same answer without the time word is rejected', () => {
    const verdict = guard({ raw, clean: 'هكلّم حسن عن الـ meeting', replacements });
    expect(verdict.accepted).toBe(false);
    expect(verdict.losses).toContainEqual({ class: 'time', token: 'بعد بكرة' });
    // The replacement's clean side is not in the answer, so it explains nothing.
    expect(verdict.unlocated).toEqual([replacements[0]]);
  });

  test.each([
    ['name', 'كلم حسن… قصدي حسين', 'كلم حسين', 'حسن… قصدي حسين', 'حسين', true],
    ['name', 'كلم حسن… قصدي حسين', 'كلم', 'حسن… قصدي حسين', '', false],
    ['number', 'الساعة 5 لا 6', 'الساعة 6', '5 لا 6', '6', true],
    ['number', 'هات 5 لا 6 كراتين', 'هات كراتين', '5 لا 6', '', false],
    ['time', 'الخميس… لا الجمعة', 'الجمعة', 'الخميس… لا الجمعة', 'الجمعة', true],
    // A correction to another class does not cover the lost word: a time word replaced by a name.
    ['time', 'كلم بكرة… قصدي حسن', 'كلم حسن', 'بكرة… قصدي حسن', 'حسن', false],
    [
      'glossary',
      'ابعت الإيميل… قصدي الميتنج',
      'ابعت الـ meeting',
      'الإيميل… قصدي الميتنج',
      'الـ meeting',
      true,
    ],
  ])('%s: %s → %s', (_kind, rawText, clean, from, to, accepted) => {
    expect(
      guard({
        raw: rawText,
        clean,
        replacements: [{ raw: from, clean: to, kind: 'self_correction' }],
      }).accepted,
    ).toBe(accepted);
  });

  test.each(['filler', 'spelling', 'glossary', 'franco'])(
    'only `self_correction` may drop a protected word, not `%s`',
    (kind) => {
      const verdict = guard({
        raw: 'كلم حسن… قصدي حسين',
        clean: 'كلم حسين',
        replacements: [{ raw: 'حسن… قصدي حسين', clean: 'حسين', kind }],
      });
      expect(verdict.losses).toEqual([{ class: 'name', token: 'حسن' }]);
    },
  );

  test('a replacement whose raw side is not in the raw text explains nothing', () => {
    const verdict = guard({
      raw: 'كلم حسن… قصدي حسين',
      clean: 'كلم حسين',
      replacements: [{ raw: 'محمد… قصدي حسين', clean: 'حسين', kind: 'self_correction' }],
    });
    expect(verdict.accepted).toBe(false);
    expect(verdict.unlocated).toHaveLength(1);
  });

  test('a replacement found only after folding (ة/ه, ellipsis) is located', () => {
    const verdict = guard({
      raw: 'بكرة… لا بعد بكرة هكلمه',
      clean: 'بعد بكرة هكلمه.',
      replacements: [{ raw: 'بكره لا بعد بكره', clean: 'بعد بكرة', kind: 'self_correction' }],
    });
    expect(verdict).toMatchObject({ accepted: true, unlocated: [] });
  });
});

describe('edit report (allowed edits)', () => {
  test('fillers, replacements, Franco spans and punctuation are explained', () => {
    const verdict = guard({
      raw: 'آآ يعني هكلم حسن ايه بكره عشان ال الفاتوره',
      clean: 'هكلم حسن بكرة عشان الفاتورة.',
      replacements: [
        { raw: 'آآ يعني', clean: '', kind: 'filler' },
        { raw: 'ايه', clean: '', kind: 'filler' },
        { raw: 'ال الفاتوره', clean: 'الفاتورة', kind: 'filler' },
      ],
    });
    expect(verdict).toMatchObject({ accepted: true, unexplained: { removed: [], added: [] } });
  });

  test('an unexplained edit of an unprotected word is reported, not rejected', () => {
    const verdict = guard({ raw: 'اشتري عيش وجبنة', clean: 'اشتري عيش ولبن', replacements: [] });
    expect(verdict.accepted).toBe(true);
    expect(verdict.unexplained).toEqual({ removed: ['وجبنه'], added: ['ولبن'] });
  });
});

describe('false accepts found in review (QA on #230)', () => {
  const correction = (raw: string, clean: string) => ({ raw, clean, kind: 'self_correction' });

  test.each([
    // B1: time words with the same kind of fact are different words.
    ['في مارس', 'في ابريل', 'مارس'],
    ['يناير', 'فبراير', 'يناير'],
    ['بعد أسبوعين', 'بعد الأسبوع', 'أسبوعين'],
    ['بعد شهرين', 'بعد الشهر', 'شهرين'],
    ['بعد ساعتين', 'بعد ساعة', 'ساعتين'],
    ['يوم السبت', 'يوم الأحد', 'يوم السبت'],
  ])('B1: «%s» → «%s» loses «%s»', (raw, clean, token) => {
    const verdict = guard({ raw, clean, replacements: [] });
    expect(verdict.accepted).toBe(false);
    expect(verdict.losses).toContainEqual({ class: 'time', token });
  });

  test.each([
    ['يوم السبت', 'السبت'],
    ['الحد', 'الأحد'],
    ['bokra', 'بكرة'],
    ['tomorrow', 'بكرة'],
    ['el gom3a', 'الجمعة'],
  ])('B1: listed equivalents stay one word: «%s» → «%s»', (raw, clean) => {
    expect(guard({ raw: `هكلمه ${raw}`, clean: `هكلمه ${clean}`, replacements: [] }).accepted).toBe(
      true,
    );
  });

  test.each([
    // B2: one correction forgives one copy.
    ['ادفع 3 لحسن و 3 لعلي', 'ادفع 4 لحسن و لعلي', correction('3', '4'), 'number', '3'],
    ['كلم حسن وبعدين حسن تاني', 'كلم حسين وبعدين تاني', correction('حسن', 'حسين'), 'name', 'حسن'],
    ['ادفع 3 لا 4 لحسن و 3 لعلي', 'ادفع 4 لحسن و لعلي', correction('3 لا 4', '4'), 'number', '3'],
    // B3: the clean side must bring a new word of the class, not one the raw text already had.
    ['كلم حسن وحسين', 'كلم حسين', correction('حسن', 'حسين'), 'name', 'حسن'],
    ['كلم حسن وحسين', 'كلم حسين', correction('حسن وحسين', 'حسين'), 'name', 'حسن'],
    // B3: an empty clean side, or a marker at the edge, is no correction, and its «لا» stays a negation.
    ['لا تدفع لحسن', 'ادفع لحسن', correction('لا', ''), 'negation', 'لا'],
    ['لا تدفع لحسن', 'تدفع لحسن', correction('لا تدفع', 'تدفع'), 'negation', 'لا'],
  ])('B2/B3: «%s» → «%s» is rejected', (raw, clean, replacement, kind, token) => {
    const verdict = guard({ raw, clean, replacements: [replacement] });
    expect(verdict.accepted).toBe(false);
    expect(verdict.losses).toContainEqual({ class: kind, token });
  });

  test('B2: a correction with a marker still forgives its own copy', () => {
    const verdict = guard({
      raw: 'ادفع 3 لا 4 لحسن و 3 لعلي',
      clean: 'ادفع 4 لحسن و 3 لعلي',
      replacements: [correction('3 لا 4', '4')],
    });
    expect(verdict).toMatchObject({ accepted: true, untrusted: [] });
  });

  test.each([
    ['م\u200Cش هروح', 'هروح', 'negation', 'مش'],
    ['م\u200Dش هروح', 'هروح', 'negation', 'مش'],
    ['ماعمل\u200Cتش حاجة', 'عملت حاجة', 'negation', 'ماعملتش'],
    ['هكلمه بك\u200Cرة', 'هكلمه', 'time', 'بكرة'],
  ])('B5: format characters do not hide a word: %s', (raw, clean, kind, token) => {
    const verdict = guard({ raw, clean, replacements: [] });
    expect(verdict.accepted).toBe(false);
    expect(verdict.losses).toContainEqual({ class: kind, token });
  });

  test.each([
    ['٢٬٧٥٠ جنيه', '2,750 جنيه'],
    ['٢٫٥ كيلو', '2.5 كيلو'],
  ])('Arabic separators: «%s» = «%s»', (raw, clean) => {
    expect(guard({ raw, clean, replacements: [] }).accepted).toBe(true);
  });

  test('B4: a long transcript is checked in bounded time', () => {
    const sentence = 'آآ يعني هكلم حسن بكرة الساعة 5 عشان الفاتورة ومش هروح المخزن يوم السبت. ';
    const raw = sentence.repeat(1100); // about 15 000 words
    const started = performance.now();
    const verdict = guard({ raw, clean: raw.replaceAll('آآ يعني ', ''), replacements: [] });
    const elapsed = performance.now() - started;
    expect(verdict.accepted).toBe(true);
    // About 0.3 s on a dev machine; the bound leaves room for a loaded CI runner, and a quadratic scan takes > 8 s.
    expect(elapsed).toBeLessThan(3000);
  });
});
