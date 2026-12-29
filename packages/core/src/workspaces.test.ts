// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from 'vitest';
import { DEVICE_ROWS } from './sync/rows.js';
import {
  activeScopeSchema,
  PERSONAL_WORKSPACE,
  PORTFOLIO_SCOPE,
  VOCABULARY_TERM_MAX,
  vocabularyTermSchema,
  WORKSPACE_VOCABULARY_MAX,
  workspaceVocabularySchema,
} from './workspaces.js';

test('a term keeps its spellings and kind, trimmed', () => {
  expect(
    vocabularyTermSchema.parse({
      term: ' المعادي ',
      variants: ['Maadi', 'el ma3adi'],
      kind: 'place',
    }),
  ).toEqual({ term: 'المعادي', variants: ['Maadi', 'el ma3adi'], kind: 'place' });
  expect(vocabularyTermSchema.parse({ term: 'طلبات', kind: 'brand' })).toEqual({
    term: 'طلبات',
    variants: [],
    kind: 'brand',
  });
});

test.each([
  ['a plain string', 'المورد'],
  ['an empty term', { term: ' ', kind: 'jargon' }],
  ['a long term', { term: 'م'.repeat(VOCABULARY_TERM_MAX + 1), kind: 'jargon' }],
  ['an unknown kind', { term: 'x', kind: 'person' }],
  ['an extra field', { term: 'x', kind: 'jargon', weight: 1 }],
])('refuses %s', (_, value) => {
  expect(vocabularyTermSchema.safeParse(value).success).toBe(false);
});

test('a vocabulary has at most 200 terms', () => {
  const term = { term: 'x', variants: [], kind: 'jargon' } as const;
  const full = Array.from({ length: WORKSPACE_VOCABULARY_MAX }, () => term);
  expect(workspaceVocabularySchema.safeParse(full).success).toBe(true);
  expect(workspaceVocabularySchema.safeParse([...full, term]).success).toBe(false);
});

test('the Personal workspace is a valid row a device can hold', () => {
  const now = '2026-12-26T10:00:00.000Z';
  const row = DEVICE_ROWS.workspaces.parse({
    ...PERSONAL_WORKSPACE,
    id: '01900000-0000-7000-9000-000000000013',
    tenant_id: '01900000-0000-7000-9000-000000000001',
    created_at: now,
    updated_at: now,
    created_by: { kind: 'system' },
  });
  expect(row).toMatchObject({
    kind: 'personal',
    name: 'شخصي',
    pulse_enabled: false,
    vocabulary: [],
  });
  // As `workspaces_personal_check`: refused on the device, not only later by the server.
  for (const change of [{ archived_at: now }, { deleted_at: now }]) {
    expect(DEVICE_ROWS.workspaces.safeParse({ ...row, ...change }).success).toBe(false);
  }
  expect(
    DEVICE_ROWS.workspaces.safeParse({ ...row, kind: 'business', archived_at: now }).success,
  ).toBe(true);
});

test('[F4.1] an active scope is one workspace or the portfolio, nothing else', () => {
  expect(activeScopeSchema.parse(PORTFOLIO_SCOPE)).toEqual({ kind: 'portfolio' });
  const id = '01900000-0000-7000-8000-000000000001';
  expect(activeScopeSchema.parse({ kind: 'workspace', id })).toEqual({ kind: 'workspace', id });
  for (const wrong of [
    { kind: 'workspace' },
    { kind: 'workspace', id: 'x' },
    { kind: 'all' },
    null,
  ]) {
    expect(activeScopeSchema.safeParse(wrong).success).toBe(false);
  }
});
