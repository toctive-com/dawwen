// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { activeTokenAt, completeToken, parseInlineTokens, tokenWordOf } from './inline-tokens.js';

/** One `|` marks the caret; the text is what comes before and after it. */
const at = (marked: string) => {
  const caret = marked.indexOf('|');
  if (caret === -1 || marked.indexOf('|', caret + 1) !== -1) {
    throw new Error(`Mark the caret with exactly one "|": ${marked}`);
  }
  return activeTokenAt(marked.slice(0, caret) + marked.slice(caret + 1), caret);
};

describe('activeTokenAt', () => {
  test.each([
    ['@|', { kind: 'person', query: '', start: 0, end: 1 }],
    ['كلم @7as|', { kind: 'person', query: '7as', start: 4, end: 8 }],
    ['كلم @7|', { kind: 'person', query: '7' }],
    ['اشتري #مك|', { kind: 'tag', query: 'مك' }],
    ['اشتري #مك|تب بكرة', { kind: 'tag', query: 'مك', start: 6, end: 11 }],
    ['x،#مه|', { kind: 'tag', query: 'مه' }],
    ['(@حس|', { kind: 'person', query: 'حس' }],
    ['@حسن_ع|', { kind: 'person', query: 'حسن_ع' }],
    ['@\u200Fحس|', { kind: 'person', query: 'حس', start: 0 }],
  ])('%s', (marked, expected) => {
    expect(at(marked)).toMatchObject(expected);
  });

  test.each([
    ['no sign', 'كلم حسن|'],
    ['an e-mail address', 'mail a@b|'],
    ['an address that goes on', 'see x.com/#to|'],
    ['a numeric tag', 'فاتورة #15|'],
    ['a priority', 'مهم !1|'],
    ['after the token, past a space', '@حسن |'],
    ['a sign inside a word', 'C#|'],
  ])('%s: none', (_, marked) => {
    expect(at(marked)).toBeNull();
  });

  test('a caret outside the text', () => {
    expect(activeTokenAt('@a', 5)).toBeNull();
    expect(activeTokenAt('@a', -1)).toBeNull();
  });
});

describe('completeToken', () => {
  test('replaces the typed word, keeps the sign, adds one space', () => {
    const text = 'كلم @7as';
    const token = activeTokenAt(text, text.length);
    expect(token).not.toBeNull();
    if (!token) return;
    expect(completeToken(text, token, 'حسن')).toEqual({ text: 'كلم @حسن ', caret: 9 });
  });

  test('in the middle of a word, the whole word goes; an existing space stays single', () => {
    const text = 'اشتري #مكتب بكرة';
    const token = activeTokenAt(text, 8);
    if (!token) throw new Error('no token');
    expect(completeToken(text, token, 'مكتبة')).toEqual({ text: 'اشتري #مكتبة بكرة', caret: 13 });
  });

  test('a name of two words becomes one token word, which the parser reads back', () => {
    expect(tokenWordOf(' حسن  علي ')).toBe('حسن_علي');
    const { text } = completeToken('@ح', { start: 0, end: 2 }, 'حسن علي');
    expect(parseInlineTokens(text).people).toEqual(['حسن_علي']);
  });
});
