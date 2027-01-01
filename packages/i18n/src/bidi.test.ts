// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import {
  directionOfText,
  isolate,
  isolateRuns,
  lineDirections,
  stripBidiControls,
} from './bidi.js';

const [LRI, RLI, FSI, PDI] = ['\u2066', '\u2067', '\u2068', '\u2069'];

test.each([
  ['Call the supplier about invoice 1500', 'ltr'],
  ['عندي meeting مع الـ supplier', 'rtl'],
  ['Meeting مع حسن', 'ltr'],
  ['3:30 اجتماع', 'rtl'],
  ['٣ pages', 'ltr'],
  ['📞 «Ahmed»', 'ltr'],
  ['- [ ] اتصل', 'rtl'],
  ['שלום', 'rtl'],
  ['ـــ abc', 'rtl'],
  ['été', 'ltr'],
  ['\u200Fabc', 'rtl'],
  ['\u061C1', 'rtl'],
  ['\u200Eعربي', 'ltr'],
  [`${FSI}Ahmed${PDI} جه`, 'rtl'],
  [`${RLI}${LRI}a${PDI}b${PDI} c`, 'ltr'],
  [`${PDI}abc`, 'ltr'],
  [`${FSI}never closed\nعربي`, 'rtl'],
])('%j goes %s', (text, direction) => {
  expect(directionOfText(text, undefined)).toBe(direction);
});

test.each(['', '1500', '3:30', '٣:٣٠', '🙂', '+20 10 1234', `${FSI}abc${PDI}`])(
  'without a letter of its own, %j goes as the fallback says',
  (text) => {
    expect(directionOfText(text, 'rtl')).toBe('rtl');
    expect(directionOfText(text, 'ltr')).toBe('ltr');
    expect(directionOfText(text, undefined)).toBeUndefined();
  },
);

test('a value is wrapped, and cannot get out', () => {
  expect(isolate('Ahmed')).toBe(`${FSI}Ahmed${PDI}`);
  expect(isolate('')).toBe('');
  expect(isolate(`a${PDI}b`)).toBe(`${FSI}ab${PDI}`);
  expect(isolate(`a${RLI}b`)).toBe(`${FSI}a${RLI}b${PDI}${PDI}`);
  // A new line ends the part, so each line has its own.
  expect(isolate('a\r\n\nb')).toBe(`${FSI}a${PDI}\r\n\n${FSI}b${PDI}`);
  expect(isolate(`${RLI}a\u2029`)).toBe(`${FSI}${RLI}a${PDI}${PDI}\u2029`);
  expect(isolate(isolate('a'))).toBe(`${FSI}${FSI}a${PDI}${PDI}`);
});

/** Lines as `bodyLines` of core gives them; a checklist mark is 6 long here. */
const lines = (...texts: string[]) =>
  texts.map((text) =>
    /^[-*+] \[[ xX]\] /u.test(text)
      ? { text, checklist: { checked: text[3] !== ' ', labelStart: 6 } }
      : { text },
  );

test.each<[string[], ('rtl' | 'ltr')[]]>([
  [
    ['اطلب offer من المورد', 'Send the invoice to Hassan by 3:30'],
    ['rtl', 'ltr'],
  ],
  [
    ['Meeting مع حسن', 'اجتماع with Hassan'],
    ['ltr', 'rtl'],
  ],
  [
    ['- [ ] لبن 2 كيلو', '- [x] جبنة', '* [X] Bread'],
    ['rtl', 'rtl', 'ltr'],
  ],
  [
    ['عربي', '', 'English'],
    ['rtl', 'ltr', 'ltr'],
  ],
  [
    [`${FSI}Ahmed${PDI} جه`, 'ok'],
    ['rtl', 'ltr'],
  ],
  [[], []],
])('each line of %j has its own direction', (texts, directions) => {
  expect(lineDirections(lines(...texts), 'ltr')).toEqual(directions);
});

test('a line without letters takes the fallback; the mark of a checklist line is not its first letter', () => {
  expect(lineDirections(lines('عربي', '', '٣:٣٠', '- [x] ', 'x'), 'rtl')).toEqual([
    'rtl',
    'rtl',
    'rtl',
    'rtl',
    'ltr',
  ]);
  expect(lineDirections([{ text: '- [x] جبنة' }], undefined)).toEqual(['ltr']);
  expect(lineDirections(lines(`${FSI}never closed`), undefined)).toEqual([undefined]);
});

describe('isolateRuns', () => {
  const wrap = (text: string) => `${FSI}${text}${PDI}`;

  test.each([
    ['عندك اجتماع مع Ahmed 3:30', `عندك اجتماع مع ${wrap('Ahmed')} ${wrap('3:30')}`],
    ['كلّم Ahmed Ali بكرة', `كلّم ${wrap('Ahmed Ali')} بكرة`],
    ['الفاتورة 1,500 ج.م.', `الفاتورة ${wrap('1,500')} ج.م.`],
    ['خصم 15% على الـ iPhone 15.', `خصم ${wrap('15%')} على الـ ${wrap('iPhone')} ${wrap('15')}.`],
    ['مراجعة Q&A يوم 6/1', `مراجعة ${wrap('Q&A')} يوم ${wrap('6/1')}`],
    ['متأخرة ٣ أيام', `متأخرة ${wrap('٣')} أيام`],
    ['مفيش حاجة', 'مفيش حاجة'],
    ['١٬٠٠٠ حاجة', `${wrap('١٬٠٠٠')} حاجة`],
    ['اتنين ونص: ٣٫٥ كيلو', `اتنين ونص: ${wrap('٣٫٥')} كيلو`],
    ['خصم ١٥٪', `خصم ${wrap('١٥٪')}`],
    ['رقمه 010 1234 5678 يا ريت', `رقمه ${wrap('010 1234 5678')} يا ريت`],
    ['كود البلد +20 10 1234', `كود البلد ${wrap('+20 10 1234')}`],
    ['الحرارة -5 والرطوبة −3', `الحرارة ${wrap('-5')} والرطوبة ${wrap('−3')}`],
    ['بين 3 و 4', `بين ${wrap('3')} و ${wrap('4')}`],
    ['صفحة 3 4', `صفحة ${wrap('3')} ${wrap('4')}`],
    ['من 2-3 أيام', `من ${wrap('2-3')} أيام`],
  ])('in Arabic, %j', (text, expected) => {
    expect(isolateRuns(text, 'rtl')).toBe(expected);
  });

  test('in English, isolates Arabic words and leaves digits alone', () => {
    expect(isolateRuns('Call حسن علي at 3:30.', 'ltr')).toBe(`Call ${wrap('حسن علي')} at 3:30.`);
  });

  test('keeps parts that are isolated already, nested ones too', () => {
    const text = `مع ${wrap(`Ahmed ${wrap('3')}`)} و Sara`;
    expect(isolateRuns(text, 'rtl')).toBe(`مع ${wrap(`Ahmed ${wrap('3')}`)} و ${wrap('Sara')}`);
    expect(isolateRuns(isolateRuns(text, 'rtl'), 'rtl')).toBe(isolateRuns(text, 'rtl'));
  });

  test('a new paragraph closes an isolate that was never closed', () => {
    expect(isolateRuns(`${FSI}abc\nمع Sara`, 'rtl')).toBe(`${FSI}abc\nمع ${wrap('Sara')}`);
  });
});

test('stripBidiControls removes every ordering mark and keeps the rest', () => {
  expect(
    stripBidiControls(
      `\u202Eabc\u202C ${FSI}حسن${PDI} \u200Fx\u200E\u061C ${LRI}${RLI}\u202A\u202B\u202D`,
    ),
  ).toBe('abc حسن x ');
});
