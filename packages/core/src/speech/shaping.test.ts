// SPDX-License-Identifier: AGPL-3.0-only
// F3.3 Behavior 2 (T3.3-04): the spoken shaping rules.
import { describe, expect, test } from 'vitest';
import {
  SPEAKING_RATE,
  SPOKEN_MAX_SECONDS,
  shapeSpokenReply,
  spokenWords,
  stripInlineMarkdown,
} from './shaping.js';
import { spokenForm } from './spoken-form.js';

const speak = (text: string, options?: Parameters<typeof shapeSpokenReply>[1]) =>
  shapeSpokenReply({ text }, options).text;

describe('stripInlineMarkdown', () => {
  test.each([
    ['**بكرة** الساعة `3`', 'بكرة الساعة 3'],
    ['*مهم* و_كمان_ ده', 'مهم و_كمان_ ده'], // `_` inside a word is not emphasis
    ['_مهم_ جداً', 'مهم جداً'],
    ['***كله***', 'كله'],
    ['**_both_**', 'both'],
    ['~~اتلغى~~ اتأجل', 'اتلغى اتأجل'],
    ['[كلّم المحاسب](dawwen://items/123)', 'كلّم المحاسب'],
    ['شوف [الملف][ref] ده', 'شوف الملف ده'],
    ['![صورة](https://example.com/a.png)اللينك', 'اللينك'],
    ['<https://dawwen.app>', 'https://dawwen.app'],
    ['سطر<br>تاني <b>مهم</b>', 'سطر تاني مهم'],
    ['ملاحظة[^1] هنا', 'ملاحظة هنا'],
    ['5 \\* 3 = 15', '5 * 3 = 15'],
    ['\\*مش مايل\\*', '*مش مايل*'],
    ['my_file_name.txt', 'my_file_name.txt'],
    ['snake_case and __init__', 'snake_case and init'],
    ['2 * 3 * 4', '2 * 3 * 4'],
    ['\u200fالساعة\u200e 3:30\u2067 PM\u2069', 'الساعة 3:30 PM'],
    ['  كتير   من\tالمسافات  ', 'كتير من المسافات'],
  ])('%j → %j', (input, expected) => {
    expect(stripInlineMarkdown(input)).toBe(expected);
  });
});

describe('spokenWords', () => {
  test.each([
    ['', 0],
    ['كلمة', 1],
    ['عندك تلات حاجات', 3],
    ['1500', 2], // ألف وخمسمية
    ['٣', 1], // Arabic-Indic digits count as their number
    ['3:30', 2],
    ['EGP 1,500', 3],
    ['01001234567', 11], // a phone number, digit by digit
    ['— ، .', 0],
    ['order#4521', 6], // the word, then «أربع تلاف وخمسمية وواحد وعشرين»
  ])('%j → %i', (text, words) => {
    expect(spokenWords(text)).toBe(words);
  });
});

describe('[F3.3 B2] Markdown strip', () => {
  test('headings become sentences', () => {
    expect(speak('## ملخص النهارده\nعندك ميتنج الساعة 3.')).toBe(
      'ملخص النهارده. عندك ميتنج الساعة 3.',
    );
  });

  test('paragraph lines join and keep their own punctuation', () => {
    expect(speak('تمام،\nهفكّرك بكرة الصبح\n\nحاجة تانية؟')).toBe(
      'تمام، هفكّرك بكرة الصبح. حاجة تانية؟',
    );
  });

  test('block quotes, rules and link definitions are not read', () => {
    expect(speak('> المورد قال إنه جاي\n\n---\n\n[ref]: https://x.y\nخلاص.')).toBe(
      'المورد قال إنه جاي. خلاص.',
    );
  });

  test('setext headings keep their text', () => {
    expect(speak('ملخص\n===\nكله تمام.')).toBe('ملخص. كله تمام.');
  });

  test('fenced code is skipped and the reply says the details are on screen', () => {
    const shaped = shapeSpokenReply({ text: 'ده الأمر:\n```bash\nnpm run build\n```\nجرّبه.' });
    expect(shaped.text).toBe('ده الأمر. جرّبه. التفاصيل على الشاشة.');
    expect(shaped.detailsOnScreen).toBe(true);
  });

  test('an unclosed fence hides the rest', () => {
    expect(speak('Run this:\n~~~\nrm -rf build\nmore code')).toBe(
      'Run this. The details are on the screen.',
    );
  });

  test('tool-free plain replies pass unchanged', () => {
    const shaped = shapeSpokenReply({ text: 'تمام، اتسجلت.' });
    expect(shaped).toMatchObject({
      text: 'تمام، اتسجلت.',
      language: 'ar',
      omittedListItems: 0,
      detailsOnScreen: false,
    });
  });
});

describe('[F3.3 B2] lists and tables', () => {
  const afternoon = [
    'عندك خمس حاجات:',
    '- **ميتنج المورد** الساعة ٣:٣٠',
    '- كلّم المحاسب.',
    '- اشتري لبن',
    '- ادفع الكهربا',
    '- روح الجيم',
  ].join('\n');

  test('an Arabic list reads its top three, then how many more are on screen', () => {
    const shaped = shapeSpokenReply({ text: afternoon });
    expect(shaped.text).toBe(
      'عندك خمس حاجات: ميتنج المورد الساعة ٣:٣٠؛ كلّم المحاسب؛ اشتري لبن. وفيه كمان حاجتين على الشاشة.',
    );
    expect(shaped.omittedListItems).toBe(2);
    expect(shaped.detailsOnScreen).toBe(false);
  });

  test.each([
    [4, 'وفيه كمان حاجة واحدة على الشاشة.'],
    [5, 'وفيه كمان حاجتين على الشاشة.'],
    [7, 'وفيه كمان أربع حاجات على الشاشة.'],
    [14, 'وفيه كمان حداشر حاجة على الشاشة.'],
  ])('%i items → %j in Egyptian agreement', (count, phrase) => {
    const text = Array.from({ length: count }, (_, i) => `- حاجة ${String(i + 1)}`).join('\n');
    expect(speak(text, { maxSeconds: Number.POSITIVE_INFINITY }).endsWith(phrase)).toBe(true);
  });

  test('an English list says "and N more"', () => {
    const shaped = shapeSpokenReply({
      text: 'You have 5 tasks:\n1. Call the accountant\n2. Buy milk\n3) Pay the bill\n4. Gym\n5. Read',
    });
    expect(shaped.text).toBe(
      'You have 5 tasks: Call the accountant; Buy milk; Pay the bill. And 2 more on the screen.',
    );
    expect(shaped.language).toBe('en');
  });

  test('three items or fewer are all read, with no count phrase', () => {
    expect(speak('- أ\n- ب\n- ج')).toBe('أ؛ ب؛ ج.');
  });

  test('Arabic-Indic numbered lists, bullets and checklists are list items', () => {
    expect(speak('١. لبن\n٢. عيش')).toBe('لبن؛ عيش.');
    expect(speak('• لبن\n• عيش')).toBe('لبن؛ عيش.');
    expect(speak('- [x] لبن\n- [ ] عيش')).toBe('لبن؛ عيش.');
  });

  test('sub-items are details left to the screen; continuation lines join their item', () => {
    const text = [
      '- المورد',
      '  - اتصل امبارح',
      '    وقال هيبعت',
      '- المحاسب',
      '  عايز الفواتير',
      '- البنك',
    ].join('\n');
    expect(speak(text)).toBe('المورد؛ المحاسب عايز الفواتير؛ البنك.');
  });

  test('a loose list (blank lines between items) is one list', () => {
    expect(speak('1. أ\n\n2. ب\n\n3. ج\n\n4. د')).toBe('أ؛ ب؛ ج. وفيه كمان حاجة واحدة على الشاشة.');
  });

  test('two lists are truncated each on its own and the omitted count adds up', () => {
    const text = '- 1\n- 2\n- 3\n- 4\n\nوكمان:\n\n- أ\n- ب\n- ج\n- د\n- ه';
    const shaped = shapeSpokenReply({ text }, { maxSeconds: Number.POSITIVE_INFINITY });
    expect(shaped.omittedListItems).toBe(3);
    expect(shaped.text).toContain('1؛ 2؛ 3. وفيه كمان حاجة واحدة على الشاشة.');
    expect(shaped.text).toContain('وكمان: أ؛ ب؛ ج. وفيه كمان حاجتين على الشاشة.');
  });

  test('a table reads its rows without the header, cells by commas', () => {
    const text = [
      '| الميعاد | الساعة |',
      '|---|:---:|',
      '| المورد | 3:30 |',
      '| المحاسب | 5 |',
      '| الجيم | 8 |',
      '| العشا | 9 |',
    ].join('\n');
    const shaped = shapeSpokenReply({ text });
    expect(shaped.text).toBe(
      'المورد، 3:30؛ المحاسب، 5؛ الجيم، 8. وفيه كمان حاجة واحدة على الشاشة.',
    );
    expect(shaped.omittedListItems).toBe(1);
  });

  test('a list right after a table is its own list', () => {
    const text = '| a | b |\n|---|---|\n| 1 | 2 |\n- x\n- y';
    expect(speak(text, { language: 'en' })).toBe('1, 2. x; y.');
  });

  test('listLimit changes how many items are read', () => {
    expect(speak(afternoon, { listLimit: 1 })).toBe(
      'عندك خمس حاجات: ميتنج المورد الساعة ٣:٣٠. وفيه كمان أربع حاجات على الشاشة.',
    );
  });

  test('a reply that is only a list', () => {
    const shaped = shapeSpokenReply({ text: '- one\n- two\n- three\n- four\n- five\n- six' });
    expect(shaped.text).toBe('one; two; three. And 3 more on the screen.');
  });

  test('a list whose items are all empty reads nothing, and the lead-in colon ends the sentence', () => {
    expect(speak('عندك:\n- **  **\n- ``')).toBe('عندك.');
  });
});

describe('[F3.3 B2] chips are read as their titles', () => {
  test('tool chips come before the answer, without their marks', () => {
    const shaped = shapeSpokenReply({
      text: 'هفكّرك بكرة الصبح.',
      chips: [{ title: '✓ عملت تاسك: كلّم المحاسب' }],
    });
    expect(shaped.text).toBe('عملت تاسك: كلّم المحاسب. هفكّرك بكرة الصبح.');
  });

  test('a chip the text already says (folded) is not read twice, nor a repeated chip', () => {
    const shaped = shapeSpokenReply({
      text: 'حطيت [كلم المحاسب](dawwen://items/1) لبكرة.',
      chips: [{ title: 'كلّم المحاسب' }, { title: '**المورد**' }, { title: 'المورد' }],
    });
    expect(shaped.text).toBe('المورد. حطيت كلم المحاسب لبكرة.');
  });

  test('empty and symbol-only chips are skipped', () => {
    expect(
      shapeSpokenReply({ text: 'تمام.', chips: [{ title: '' }, { title: '✓ · ' }] }).text,
    ).toBe('تمام.');
  });

  test('a reply of chips only', () => {
    expect(shapeSpokenReply({ text: '', chips: [{ title: 'Created task: call Sara' }] }).text).toBe(
      'Created task: call Sara.',
    );
  });
});

describe('[F3.3 B2] the ≈ 25 s cap', () => {
  const arabicSentence = 'المورد اتصل وقال إنه هيبعت البضاعة يوم الحد الصبح بدري.'; // 10 words
  const englishSentence = 'The supplier called and said the goods arrive on Sunday morning.'; // 11 words

  test('the Arabic rate is 60 words in 25 s', () => {
    expect(SPEAKING_RATE.ar * SPOKEN_MAX_SECONDS).toBe(60);
  });

  test('a reply under the cap is read whole', () => {
    const text = Array.from({ length: 6 }, () => arabicSentence).join(' '); // 60 words
    const shaped = shapeSpokenReply({ text });
    expect(shaped.text).toBe(text);
    expect(shaped.detailsOnScreen).toBe(false);
    expect(shaped.estimatedSeconds).toBe(25);
  });

  test('an Arabic reply over the cap is cut at a sentence and points to the screen', () => {
    const text = Array.from({ length: 8 }, () => arabicSentence).join(' '); // 80 words
    const shaped = shapeSpokenReply({ text });
    expect(shaped.text).toBe(
      `${Array.from({ length: 5 }, () => arabicSentence).join(' ')} التفاصيل على الشاشة.`,
    );
    expect(shaped.detailsOnScreen).toBe(true);
    expect(shaped.estimatedSeconds).toBeLessThanOrEqual(SPOKEN_MAX_SECONDS);
  });

  test('an English reply is capped at its own rate', () => {
    const text = Array.from({ length: 10 }, () => englishSentence).join(' ');
    const shaped = shapeSpokenReply({ text });
    expect(shaped.text).toBe(
      `${Array.from({ length: 5 }, () => englishSentence).join(' ')} The details are on the screen.`,
    );
    expect(shaped.estimatedSeconds).toBeLessThanOrEqual(SPOKEN_MAX_SECONDS);
  });

  test('numbers count as the words they are read as', () => {
    // «1,250,000» alone is «مليون ومتين وخمسين ألف»: each sentence is longer than its tokens.
    const sentence = 'حوّلت 1250000 جنيه و٣٥٠٠ جنيه للمورد.';
    const shaped = shapeSpokenReply({ text: Array.from({ length: 6 }, () => sentence).join(' ') });
    expect(spokenWords(sentence)).toBeGreaterThan(sentence.split(' ').length);
    expect(shaped.detailsOnScreen).toBe(true);
    expect(shaped.estimatedSeconds).toBeLessThanOrEqual(SPOKEN_MAX_SECONDS);
  });

  test('one very long sentence is cut at a clause', () => {
    const text = `أول حاجة ${Array.from({ length: 40 }, (_, i) => `بند ${String(i + 1)}`).join('، ')}.`;
    const shaped = shapeSpokenReply({ text });
    expect(shaped.detailsOnScreen).toBe(true);
    expect(shaped.text).toMatch(/^أول حاجة بند 1، بند 2، .+بند \d+\. التفاصيل على الشاشة\.$/u);
    expect(shaped.text).not.toMatch(/،\./u);
    expect(shaped.estimatedSeconds).toBeLessThanOrEqual(SPOKEN_MAX_SECONDS);
  });

  test('one very long sentence without clauses is cut at a word', () => {
    const text = `${'كلمة '.repeat(100).trim()}.`;
    const shaped = shapeSpokenReply({ text });
    expect(shaped.text).toBe(`${'كلمة '.repeat(57).trim()}. التفاصيل على الشاشة.`);
    expect(spokenWords(shaped.text)).toBe(60);
  });

  test('a long sentence after a short one is cut at a clause, not left out', () => {
    const text = `تمام. ${Array.from({ length: 40 }, () => 'بند جديد').join('، ')}.`;
    const shaped = shapeSpokenReply({ text });
    expect(shaped.text.startsWith('تمام. بند جديد، بند جديد')).toBe(true);
    expect(shaped.estimatedSeconds).toBeLessThanOrEqual(SPOKEN_MAX_SECONDS);
  });

  test('a long unbroken sentence late in the reply is left to the screen', () => {
    const lead = Array.from({ length: 4 }, () => arabicSentence).join(' '); // 40 of 57 words
    const text = `${lead} ${'كلمة '.repeat(50).trim()}.`;
    expect(speak(text)).toBe(`${lead} التفاصيل على الشاشة.`);
  });

  test('a cut list keeps the lead-in as a sentence', () => {
    const items = Array.from({ length: 3 }, () => `- ${'بند طويل جداً '.repeat(8).trim()}`);
    const shaped = shapeSpokenReply({
      text: `${'مقدمة طويلة '.repeat(25).trim()}:\n${items.join('\n')}`,
    });
    expect(shaped.text).toBe(`${'مقدمة طويلة '.repeat(25).trim()}. التفاصيل على الشاشة.`);
  });

  test('maxSeconds: Infinity turns the cap off; a tiny cap leaves only the pointer', () => {
    const text = Array.from({ length: 20 }, () => arabicSentence).join(' ');
    expect(speak(text, { maxSeconds: Number.POSITIVE_INFINITY })).toBe(text);
    expect(speak(text, { maxSeconds: 1 })).toBe('التفاصيل على الشاشة.');
    expect(speak(text, { maxSeconds: 0 })).toBe('التفاصيل على الشاشة.');
  });

  test('the list phrase counts toward the cap', () => {
    const items = Array.from({ length: 6 }, () => `- ${'بند '.repeat(19).trim()}`).join('\n');
    const shaped = shapeSpokenReply({ text: items });
    expect(shaped.estimatedSeconds).toBeLessThanOrEqual(SPOKEN_MAX_SECONDS);
    expect(shaped.detailsOnScreen).toBe(true);
    expect(shaped.omittedListItems).toBe(3);
  });
});

describe('[F3.3 B2] language and mixed direction', () => {
  test('Arabic with English terms is Arabic', () => {
    const shaped = shapeSpokenReply({ text: 'الـ **meeting** مع Sara الساعة 3 PM.' });
    expect(shaped.language).toBe('ar');
    expect(shaped.text).toBe('الـ meeting مع Sara الساعة 3 PM.');
  });

  test('English with an Arabic name is English', () => {
    const shaped = shapeSpokenReply({
      text: 'You have a call with محمد at 3.\n- a\n- b\n- c\n- d',
    });
    expect(shaped.language).toBe('en');
    expect(shaped.text).toBe('You have a call with محمد at 3. a; b; c. And 1 more on the screen.');
  });

  test('Franco words count as Arabic', () => {
    expect(shapeSpokenReply({ text: '7assan 3ayez a2ol meeting.' }).language).toBe('ar');
  });

  test('the language option wins over detection', () => {
    expect(shapeSpokenReply({ text: '- a\n- b\n- c\n- d' }, { language: 'ar' }).text).toBe(
      'a؛ b؛ c. وفيه كمان حاجة واحدة على الشاشة.',
    );
  });

  test('bidi marks and isolates are dropped, digit scripts are kept for spokenForm', () => {
    const shaped = shapeSpokenReply({
      text: '\u2067الميعاد\u2069 \u200eEGP 1,500\u200e يوم ١٩ ديسمبر.',
    });
    expect(shaped.text).toBe('الميعاد EGP 1,500 يوم ١٩ ديسمبر.');
  });

  test('the shaped text goes through spokenForm', () => {
    const shaped = shapeSpokenReply({ text: '**المبلغ**: EGP 1,500' });
    expect(spokenForm(shaped.text, { language: shaped.language })).toBe(
      'المبلغ: ألف وخمسمية جنيه.',
    );
  });
});

describe('[F3.3 B2] edge cases', () => {
  test.each(['', '   ', '\n\n', '---', '```\n```', '![](x.png)'])('%j reads nothing', (text) => {
    const shaped = shapeSpokenReply({ text });
    expect(shaped.text === '' || shaped.text === 'التفاصيل على الشاشة.').toBe(true);
    expect(shaped.omittedListItems).toBe(0);
  });

  test('an empty reply is empty Arabic with no time', () => {
    expect(shapeSpokenReply({ text: '' })).toEqual({
      text: '',
      language: 'ar',
      estimatedSeconds: 0,
      omittedListItems: 0,
      detailsOnScreen: false,
    });
  });

  test('a reply of only a code block still points to the screen', () => {
    expect(speak('```\nconsole.log(1)\n```')).toBe('التفاصيل على الشاشة.');
  });

  test('Windows line breaks', () => {
    expect(speak('- أ\r\n- ب\r\n- ج\r\n- د')).toBe('أ؛ ب؛ ج. وفيه كمان حاجة واحدة على الشاشة.');
  });

  test('decimals and times are not sentence ends', () => {
    const text = `${'النسبة 1.5 والساعة 3.30 تمام '.repeat(12).trim()}.`;
    const shaped = shapeSpokenReply({ text });
    expect(shaped.text).not.toMatch(/1\.$|3\.$/u);
    expect(shaped.detailsOnScreen).toBe(true);
  });

  test('deterministic: the same reply shapes the same way', () => {
    const reply = { text: '## عنوان\n- أ\n- ب\n- ج\n- د', chips: [{ title: 'x' }] };
    expect(shapeSpokenReply(reply)).toEqual(shapeSpokenReply(reply));
  });
});
