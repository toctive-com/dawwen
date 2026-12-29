// SPDX-License-Identifier: AGPL-3.0-only
// What a workspace may hold (E4 F4.1 "Fields"). The database checks the same limits (packages/db organization.ts).
import { z } from 'zod';
import type { WorkspaceColor, WorkspaceIcon } from './enums.js';

/** `name` and `name_alt`, in characters. */
export const WORKSPACE_NAME_MAX = 60;
/** Terms of a workspace's vocabulary. */
export const WORKSPACE_VOCABULARY_MAX = 200;
/** F4.1 gives no limit for one term or its variants: these keep a term a word or a short phrase. */
export const VOCABULARY_TERM_MAX = 60;
export const VOCABULARY_VARIANTS_MAX = 10;

export const vocabularyKindSchema = z.enum(['product', 'place', 'jargon', 'brand']);

const term = z.string().trim().min(1).max(VOCABULARY_TERM_MAX);

/**
 * A word of the business that transcription and filing should know: a branch, a product, a supplier's nickname. The
 * variants are its other spellings in Arabic, Latin and Franco ("المعادي", "Maadi", "el ma3adi").
 */
export const vocabularyTermSchema = z.strictObject({
  term,
  variants: z.array(term).max(VOCABULARY_VARIANTS_MAX).default([]),
  kind: vocabularyKindSchema,
});
export type VocabularyTerm = z.infer<typeof vocabularyTermSchema>;

export const workspaceVocabularySchema = z
  .array(vocabularyTermSchema)
  .max(WORKSPACE_VOCABULARY_MAX);

/**
 * The workspace that every tenant gets when it is created (F4.1 "Bootstrap"). It can be renamed and recolored, never
 * archived or deleted, so there is always somewhere to file. No pulse: it is not a business (F8.5).
 */
export const PERSONAL_WORKSPACE = {
  name: 'شخصي',
  name_alt: 'Personal',
  kind: 'personal',
  color: 'green' satisfies WorkspaceColor,
  icon: 'user' satisfies WorkspaceIcon,
  pulse_enabled: false,
  /** The first key of fractional indexing: the businesses added later go before or after it. */
  sort_key: 'a0',
} as const;

/**
 * What this device shows (F4.1 Behavior 4): one workspace, or the portfolio of all of them. Device-local, never synced,
 * so the phone can be in "المطعم" while the desktop shows the portfolio.
 */
export const activeScopeSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('workspace'), id: z.uuid() }),
  z.strictObject({ kind: z.literal('portfolio') }),
]);
export type ActiveScope = z.infer<typeof activeScopeSchema>;

/** The scope after install, and when the chosen workspace is archived or gone. */
export const PORTFOLIO_SCOPE: ActiveScope = { kind: 'portfolio' };
