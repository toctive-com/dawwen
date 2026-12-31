// SPDX-License-Identifier: AGPL-3.0-only
import { createWorkspace, updateWorkspace, type VocabularyTerm } from '@dawwen/core';
import {
  addTerm,
  createFieldsOf,
  draftOf,
  nameProblem,
  NEW_DRAFT,
  patchOf,
  variantsOf,
  vocabularyOf,
  type WorkspaceRow,
} from '../src/workspaces/workspace-form';

const ID = '019b6a00-0000-7000-8000-000000000001';
const ROW: WorkspaceRow = {
  id: ID,
  name: 'مطعم زايد',
  name_alt: 'Zayed Kitchen',
  kind: 'business',
  color: 'orange',
  icon: 'utensils',
  vocabulary: JSON.stringify([{ term: 'المنيو', variants: ['menu'], kind: 'product' }]),
  sort_key: 'a1',
  archived_at: null,
};
const term = (word: string, kind: VocabularyTerm['kind'] = 'product'): VocabularyTerm => ({
  term: word,
  variants: [],
  kind,
});

test('a row becomes a draft, with its vocabulary decoded', () => {
  expect(draftOf(ROW)).toEqual({
    name: 'مطعم زايد',
    nameAlt: 'Zayed Kitchen',
    color: 'orange',
    icon: 'utensils',
    vocabulary: [{ term: 'المنيو', variants: ['menu'], kind: 'product' }],
  });
  expect(draftOf({ ...ROW, name_alt: null, color: null, icon: null }).nameAlt).toBe('');
});

test('a vocabulary that is not valid reads as empty instead of breaking the sheet', () => {
  expect(vocabularyOf('not json')).toEqual([]);
  expect(vocabularyOf('[{"term": ""}]')).toEqual([]);
  expect(vocabularyOf(null)).toEqual([]);
  expect(vocabularyOf([term('x')])).toEqual([term('x')]);
});

test('[F4.1-AC2] a name is taken after normalization, by any other workspace, but not by itself', () => {
  const others = [ROW, { id: 'other', name: 'المصنع' }];
  expect(nameProblem('  ', others)).toBe('required');
  expect(nameProblem('مطعم زايد ', others)).toBe('taken');
  expect(nameProblem('مطعّم زايد', others)).toBe('taken');
  expect(nameProblem('مطعم زايد', others, ID)).toBeUndefined();
  expect(nameProblem('مطعم التجمع', others)).toBeUndefined();
});

test('a new workspace is trimmed, without an empty second name, and fits the command', () => {
  const fields = createFieldsOf({ ...NEW_DRAFT, name: ' Studio ', nameAlt: '  ' });
  expect(fields).toEqual({
    name: 'Studio',
    name_alt: null,
    color: 'slate',
    icon: 'briefcase',
    vocabulary: [],
  });
  expect(createWorkspace.args.safeParse({ id: ID, sort_key: 'V', ...fields }).success).toBe(true);
});

test('the patch has only the changed fields, and nothing when nothing changed', () => {
  const before = draftOf(ROW);
  expect(patchOf(before, { ...before, name: ' مطعم زايد ' })).toBeUndefined();
  const patch = patchOf(before, { ...before, nameAlt: '', color: 'teal', vocabulary: [] });
  expect(patch).toEqual({ name_alt: null, color: 'teal', vocabulary: [] });
  expect(updateWorkspace.args.safeParse({ id: ID, patch }).success).toBe(true);
});

test('spellings are split at Latin and Arabic commas, without empty ones and repeats', () => {
  expect(variantsOf('Maadi، el ma3adi,, Maadi ,')).toEqual(['Maadi', 'el ma3adi']);
  expect(variantsOf('')).toEqual([]);
});

test('a word is added once, without its own spelling among the variants, within the limits', () => {
  expect(addTerm([], { term: ' المعادي ', variants: 'Maadi, المعادى', kind: 'place' })).toEqual({
    vocabulary: [{ term: 'المعادي', variants: ['Maadi'], kind: 'place' }],
  });
  expect(addTerm([], { term: ' ', variants: '', kind: 'place' })).toEqual({ problem: 'required' });
  expect(addTerm([term('المعادي')], { term: 'المعادى', variants: '', kind: 'place' })).toEqual({
    problem: 'taken',
  });
  const eleven = Array.from({ length: 11 }, (_, n) => `v${String(n)}`).join(',');
  expect(addTerm([], { term: 'x', variants: eleven, kind: 'jargon' })).toEqual({
    problem: 'too_many_variants',
  });
  expect(addTerm([], { term: 'x', variants: `ok, ${'y'.repeat(61)}`, kind: 'brand' })).toEqual({
    problem: 'variant_too_long',
  });
  const full = Array.from({ length: 200 }, (_, n) => term(`t${String(n)}`));
  expect(addTerm(full, { term: 'new', variants: '', kind: 'brand' })).toEqual({ problem: 'full' });
});
