// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from 'vitest';
import {
  bodyLines,
  bodySegments,
  replaceChecklistLabel,
  replaceSegment,
  toggleChecklistText,
} from './body.js';

const SHOPPING = '- [ ] لبن\n- [ ] عيش\n- [x] جبنة';
const MIXED =
  'اطلب offer من المورد\nSend it to Hassan by 3:30\n\n- [ ] لبن 2 كيلو\n* [X] Bread\nآخر سطر';

test('lines carry their offsets, their break and the checklist mark of the F2.5 format', () => {
  expect(bodyLines(SHOPPING)).toEqual([
    {
      index: 0,
      start: 0,
      end: 9,
      text: '- [ ] لبن',
      separator: '\n',
      checklist: { checked: false, labelStart: 6 },
    },
    {
      index: 1,
      start: 10,
      end: 19,
      text: '- [ ] عيش',
      separator: '\n',
      checklist: { checked: false, labelStart: 6 },
    },
    {
      index: 2,
      start: 20,
      end: 30,
      text: '- [x] جبنة',
      separator: '',
      checklist: { checked: true, labelStart: 6 },
    },
  ]);
});

test('every line break of Unicode ends a line, and an empty body is one empty line', () => {
  expect(bodyLines('a\r\nb\rc\u2029d\u0085e').map((line) => [line.text, line.separator])).toEqual([
    ['a', '\r\n'],
    ['b', '\r'],
    ['c', '\u2029'],
    ['d', '\u0085'],
    ['e', ''],
  ]);
  expect(bodyLines('')).toEqual([{ index: 0, start: 0, end: 0, text: '', separator: '' }]);
  expect(bodyLines('x\n').map((line) => line.text)).toEqual(['x', '']);
});

test.each([
  ['- [ ]', { checked: false, labelStart: 5 }],
  ['  + [x] indented', { checked: true, labelStart: 8 }],
  ['- [ ]  two spaces', { checked: false, labelStart: 6 }],
])('%j is a checklist row', (text, mark) => {
  expect(bodyLines(text)[0]?.checklist).toEqual(mark);
});

test.each(['- [ ]no space', '-[ ] x', '- [y] x', '1. [ ] x', 'text - [ ] x', '[ ] x'])(
  '%j is prose',
  (text) => {
    expect(bodyLines(text)[0]?.checklist).toBeUndefined();
  },
);

test('runs of prose are one segment each; every checklist line is a row of its own', () => {
  const segments = bodySegments(MIXED);
  expect(segments.map((segment) => segment.kind)).toEqual([
    'prose',
    'checklist',
    'checklist',
    'prose',
  ]);
  const [prose] = segments;
  expect(prose?.kind === 'prose' && MIXED.slice(prose.start, prose.end)).toBe(
    'اطلب offer من المورد\nSend it to Hassan by 3:30\n',
  );
  expect(segments[2]?.kind === 'checklist' && segments[2].line).toMatchObject({
    index: 4,
    text: '* [X] Bread',
    checklist: { checked: true },
  });
  expect(bodySegments('')).toEqual([{ kind: 'prose', start: 0, end: 0, lines: bodyLines('') }]);
});

test('replacing the text of a segment keeps the rest of the body byte for byte', () => {
  const body = 'first\r\nsecond\r\n- [ ] row\r\nlast';
  const [prose, row, tail] = bodySegments(body);
  if (prose?.kind !== 'prose' || row?.kind !== 'checklist' || tail?.kind !== 'prose')
    throw new Error('shape');
  expect(replaceSegment(body, prose, 'أول\r\nتاني\r\nتالت')).toBe(
    'أول\r\nتاني\r\nتالت\r\n- [ ] row\r\nlast',
  );
  expect(replaceSegment(body, row, '- [x] done')).toBe('first\r\nsecond\r\n- [x] done\r\nlast');
  expect(replaceSegment(body, tail, '')).toBe('first\r\nsecond\r\n- [ ] row\r\n');
  // Unchanged text gives the same body back.
  for (const segment of bodySegments(MIXED)) {
    const { start, end } = segment.kind === 'prose' ? segment : segment.line;
    expect(replaceSegment(MIXED, segment, MIXED.slice(start, end))).toBe(MIXED);
  }
});

test('a row edits only its label; the mark stays as written', () => {
  const [, row] = bodyLines('top\n  * [X] old\nend');
  expect(row && replaceChecklistLabel('top\n  * [X] old\nend', row, 'جديد 12')).toBe(
    'top\n  * [X] جديد 12\nend',
  );
  const [prose] = bodyLines('just text');
  expect(prose && replaceChecklistLabel('just text', prose, 'x')).toBe('just text');
});

test('ticking a line changes that line only, both ways', () => {
  expect(toggleChecklistText(SHOPPING, 1)).toBe('- [ ] لبن\n- [x] عيش\n- [x] جبنة');
  expect(toggleChecklistText(SHOPPING, 2)).toBe('- [ ] لبن\n- [ ] عيش\n- [ ] جبنة');
  expect(toggleChecklistText('  + [X] a', 0)).toBe('  + [ ] a');
  expect(toggleChecklistText(MIXED, 0)).toBe(MIXED);
  expect(toggleChecklistText(SHOPPING, 9)).toBe(SHOPPING);
});
