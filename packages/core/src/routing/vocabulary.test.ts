// SPDX-License-Identifier: AGPL-3.0-only
// Table tests of the vocabulary matcher (E2 F2.6 Behavior 2 "vocabulary hits per workspace"; T2.6-03).
import { describe, expect, test } from 'vitest';
import type { VocabularyTerm } from '../workspaces.js';
import { matchVocabulary, type VocabularyWorkspace } from './vocabulary.js';

const term = (text: string, variants: string[] = []): VocabularyTerm => ({
  term: text,
  variants,
  kind: 'jargon',
});

const RESTAURANT: VocabularyWorkspace = {
  id: 'W-restaurant',
  vocabulary: [term('المنيو', ['menu', 'el menu']), term('الشيف'), term('خط الإنتاج')],
};
const FACTORY: VocabularyWorkspace = {
  id: 'W-factory',
  vocabulary: [term('خط الإنتاج', ['el line']), term('المورد', ['el mored'])],
};

const CASES: readonly (readonly [string, string, readonly [string, string][]])[] = [
  ['a term as written', 'لازم نغير المنيو', [['W-restaurant', 'المنيو']]],
  [
    'with a proclitic',
    'كلم الشيف بالمنيو الجديد',
    [
      ['W-restaurant', 'المنيو'],
      ['W-restaurant', 'الشيف'],
    ],
  ],
  ['without the article', 'منيو جديد', [['W-restaurant', 'المنيو']]],
  ['harakat and hamza fold', 'الشِّيف قال', [['W-restaurant', 'الشيف']]],
  ['a Latin variant gives the term', 'update the menu', [['W-restaurant', 'المنيو']]],
  ['a Franco variant gives the term', 'kallem el mored bokra', [['W-factory', 'المورد']]],
  [
    'a phrase term in two workspaces is a hit for each',
    'وقف خط الانتاج النهارده',
    [
      ['W-restaurant', 'خط الإنتاج'],
      ['W-factory', 'خط الإنتاج'],
    ],
  ],
  ['a phrase needs its words in a run', 'خط جديد في الإنتاج', []],
  ['part of a longer word is no hit', 'المنيوهات', []],
  ['unrelated text', 'اشتري هدية لعيد ميلاد مراتي', []],
  ['empty text', '   ', []],
];

describe('matchVocabulary', () => {
  test.each(CASES)('%s', (_name, text, expected) => {
    expect(
      matchVocabulary(text, [RESTAURANT, FACTORY]).map((hit) => [hit.workspaceId, hit.term]),
    ).toEqual(expected);
  });

  test('one hit per term even when several spellings match', () => {
    expect(matchVocabulary('المنيو يعني el menu', [RESTAURANT])).toEqual([
      { workspaceId: 'W-restaurant', term: 'المنيو' },
    ]);
  });

  test('a workspace without vocabulary gives nothing', () => {
    expect(matchVocabulary('المنيو', [{ id: 'W-empty', vocabulary: [] }])).toEqual([]);
  });
});
