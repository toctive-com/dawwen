// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import {
  bodyLines,
  bodySegments,
  insertChecklistRowAfter,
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

test('a bare `- [ ]` gets its space when a label is typed, so it stays a row', () => {
  const [bare] = bodyLines('- [ ]');
  expect(bare && replaceChecklistLabel('- [ ]', bare, 'milk')).toBe('- [ ] milk');
  expect(bare && replaceChecklistLabel('- [ ]', bare, '')).toBe('- [ ]');
  const body = 'a\n  * [X]';
  const row = bodyLines(body)[1];
  expect(row).toMatchObject({ checklist: { checked: true, labelStart: 7 } });
  const typed = row ? replaceChecklistLabel(body, row, 'لبن') : '';
  expect(typed).toBe('a\n  * [X] لبن');
  expect(bodyLines(typed)[1]).toMatchObject({ checklist: { checked: true, labelStart: 8 } });
});

test('Enter after a row adds an empty unticked row with the same mark and break', () => {
  const body = '- [x] لبن\r\n  + [X]\r\nend';
  const [first, second] = bodyLines(body);
  if (!first || !second) throw new Error('shape');
  expect(insertChecklistRowAfter(body, first)).toBe('- [x] لبن\r\n- [ ] \r\n  + [X]\r\nend');
  expect(insertChecklistRowAfter(body, second)).toBe('- [x] لبن\r\n  + [X]\r\n  + [ ] \r\nend');
  const [last] = bodyLines('* [ ] x');
  expect(last && insertChecklistRowAfter('* [ ] x', last)).toBe('* [ ] x\n* [ ] ');
  const [prose] = bodyLines('text');
  expect(prose && insertChecklistRowAfter('text', prose)).toBe('text');
  // The new row reads back as a row, and typing into it keeps it one.
  const added = insertChecklistRowAfter(body, first);
  const row = bodyLines(added)[1];
  expect(row?.checklist).toEqual({ checked: false, labelStart: 6 });
  expect(row && bodyLines(replaceChecklistLabel(added, row, 'عيش'))[1]?.checklist).toBeDefined();
});

describe('round trips over generated bodies', () => {
  /** A small seeded generator, so a failure reproduces (as in capture/inline-tokens.test.ts). */
  function random(seed: number) {
    let state = seed >>> 0;
    return () => {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const BREAKS = ['\n', '\r\n', '\r', '\u2029', '\u0085'];
  const MARKS = [
    '- [ ] ',
    '- [x] ',
    '* [X] ',
    '+ [ ] ',
    '  - [ ] ',
    '\t* [x] ',
    '- [ ]',
    '- [x]',
    '-[ ] ',
    '- [y] ',
  ];
  const WORDS = [
    'لبن',
    'Bread',
    '2 كيلو',
    '👨‍👩‍👧',
    'e\u0301',
    'ﻻ',
    '3:30',
    '[',
    ']',
    ' ',
    '',
    'https://x.com',
    '\u2068a\u2069',
  ];
  const LABELS = ['', 'milk', 'عيش', '👍🏽', 'a\u0301b', ' x', '[x]'];

  const bodies = (() => {
    const next = random(20261230);
    const pick = <T>(list: readonly T[]) => list[Math.floor(next() * list.length)] as T;
    return Array.from({ length: 400 }, () => {
      const count = 1 + Math.floor(next() * 7);
      return Array.from({ length: count }, () => {
        const head = next() < 0.5 ? pick(MARKS) : '';
        const words = Array.from({ length: Math.floor(next() * 4) }, () => pick(WORDS)).join(' ');
        return head + words;
      })
        .map(
          (line, at, all) =>
            line + (at === all.length - 1 ? (next() < 0.2 ? pick(BREAKS) : '') : pick(BREAKS)),
        )
        .join('');
    });
  })();
  const pickLabel = random(7);

  test('lines cover the body exactly, in order', () => {
    for (const body of bodies) {
      const lines = bodyLines(body);
      expect(lines.map((line) => line.text + line.separator).join('')).toBe(body);
      lines.forEach((line, at) => {
        expect(line.index).toBe(at);
        expect(body.slice(line.start, line.end)).toBe(line.text);
        if (line.checklist) expect(line.checklist.labelStart).toBeLessThanOrEqual(line.text.length);
      });
    }
  });

  test('a segment replaced by its own text, or by another and back, gives the body back', () => {
    for (const body of bodies) {
      for (const segment of bodySegments(body)) {
        const { start, end } = segment.kind === 'prose' ? segment : segment.line;
        const own = body.slice(start, end);
        expect(replaceSegment(body, segment, own)).toBe(body);
        const changed = replaceSegment(body, segment, 'X');
        expect(changed.slice(0, start) + own + changed.slice(start + 1)).toBe(body);
      }
    }
  });

  test('a new label keeps the row a row, with its tick, and touches no other line', () => {
    for (const body of bodies) {
      const lines = bodyLines(body);
      for (const line of lines.filter((each) => each.checklist)) {
        const label = LABELS[Math.floor(pickLabel() * LABELS.length)] ?? '';
        const after = bodyLines(replaceChecklistLabel(body, line, label));
        expect(after).toHaveLength(lines.length);
        const row = after[line.index];
        expect(row?.checklist?.checked).toBe(line.checklist?.checked);
        expect(row?.text.slice(row.checklist?.labelStart)).toBe(label);
        after.forEach((other, at) => {
          if (at !== line.index) expect(other.text).toBe(lines[at]?.text);
        });
      }
    }
  });

  test('ticking twice gives the body back (`[X]` comes back as `[x]`), and flips that line only', () => {
    for (const body of bodies) {
      const lines = bodyLines(body);
      lines.forEach((line) => {
        const once = toggleChecklistText(body, line.index);
        const twice = toggleChecklistText(once, line.index);
        const capital =
          line.checklist?.checked === true && line.text[line.text.indexOf('[') + 1] === 'X';
        expect(twice).toBe(
          capital
            ? body.slice(0, line.start) + line.text.replace('[X]', '[x]') + body.slice(line.end)
            : body,
        );
        const after = bodyLines(once);
        after.forEach((other, at) => {
          if (at === line.index && line.checklist) {
            expect(other.checklist?.checked).toBe(!line.checklist.checked);
          } else expect(other).toEqual(lines[at]);
        });
      });
    }
  });
});
