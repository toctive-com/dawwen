// SPDX-License-Identifier: AGPL-3.0-only
// What the workspace sheet edits (F4.1 "Fields"), without React: the draft of the form, its checks, and the arguments of
// `workspace.create` and `workspace.update`. The commands check everything again; these checks only say it sooner.
import {
  normalizeArabic,
  VOCABULARY_TERM_MAX,
  VOCABULARY_VARIANTS_MAX,
  type VocabularyTerm,
  type WorkspaceColor,
  type WorkspaceIcon,
  workspaceColorSchema,
  workspaceIconSchema,
  WORKSPACE_NAME_MAX,
  WORKSPACE_VOCABULARY_MAX,
  workspaceVocabularySchema,
} from '@dawwen/core';

/** The columns of `workspaces` that every place naming a business reads: the name and its look. */
export interface WorkspaceSummary {
  id: string;
  name: string;
  kind: string;
  color: string | null;
  icon: string | null;
}

/** The columns of `workspaces` that the management screen reads. */
export interface WorkspaceRow extends WorkspaceSummary {
  name_alt: string | null;
  /** JSON in SQLite; the fake client of the tests hands out the array. */
  vocabulary: unknown;
  sort_key: string;
  archived_at: string | null;
}

/** Every live workspace, archived ones too, in the order the user gave them. Deleted ones are gone (F0.10). */
export const WORKSPACES_QUERY =
  'SELECT id, name, name_alt, kind, color, icon, vocabulary, sort_key, archived_at ' +
  'FROM workspaces WHERE deleted_at IS NULL ORDER BY sort_key, id';

/** A workspace without a colour or an icon of its own still gets a valid one. */
export function lookOf(row: Pick<WorkspaceSummary, 'kind' | 'color' | 'icon'>): {
  color: WorkspaceColor;
  icon: WorkspaceIcon;
} {
  return {
    color: workspaceColorSchema.safeParse(row.color).data ?? 'slate',
    icon:
      workspaceIconSchema.safeParse(row.icon).data ??
      (row.kind === 'personal' ? 'user' : 'briefcase'),
  };
}

/** The vocabulary of a row; one that does not parse shows as empty rather than breaking the sheet. */
export function vocabularyOf(value: unknown): VocabularyTerm[] {
  let json = value;
  if (typeof value === 'string') {
    try {
      json = JSON.parse(value) as unknown;
    } catch {
      return [];
    }
  }
  return workspaceVocabularySchema.safeParse(json ?? []).data ?? [];
}

export interface WorkspaceDraft {
  name: string;
  nameAlt: string;
  color: WorkspaceColor;
  icon: WorkspaceIcon;
  vocabulary: VocabularyTerm[];
}

/** A new business: the defaults of a row without a look. */
export const NEW_DRAFT: WorkspaceDraft = {
  name: '',
  nameAlt: '',
  ...lookOf({ kind: 'business', color: null, icon: null }),
  vocabulary: [],
};

export function draftOf(row: WorkspaceRow): WorkspaceDraft {
  return {
    name: row.name,
    nameAlt: row.name_alt ?? '',
    ...lookOf(row),
    vocabulary: vocabularyOf(row.vocabulary),
  };
}

export type NameProblem = 'required' | 'taken';

/**
 * What is wrong with the name, if anything: empty, or the name of another live workspace after `normalizeArabic`
 * (F4.1-AC2). Archived ones count: the database keeps their names unique too.
 */
export function nameProblem(
  name: string,
  others: readonly Pick<WorkspaceRow, 'id' | 'name'>[],
  id?: string,
): NameProblem | undefined {
  const trimmed = name.trim();
  if (trimmed === '') return 'required';
  const folded = normalizeArabic(trimmed);
  if (others.some((other) => other.id !== id && normalizeArabic(other.name) === folded)) {
    return 'taken';
  }
  return undefined;
}

const fieldsOf = (draft: WorkspaceDraft) => ({
  name: draft.name.trim(),
  name_alt: draft.nameAlt.trim() === '' ? null : draft.nameAlt.trim(),
  color: draft.color,
  icon: draft.icon,
  vocabulary: draft.vocabulary,
});

export type WorkspaceFields = ReturnType<typeof fieldsOf>;

/** The arguments of `workspace.create`, without the id and the sort key that the screen adds. */
export const createFieldsOf = (draft: WorkspaceDraft): WorkspaceFields => fieldsOf(draft);

/**
 * Only the fields that changed, so edits of other fields on other devices survive (§3.4 rule 2). `undefined` when
 * nothing changed, since `workspace.update` refuses an empty patch.
 */
export function patchOf(
  before: WorkspaceDraft,
  after: WorkspaceDraft,
): Partial<WorkspaceFields> | undefined {
  const old = fieldsOf(before);
  const next = fieldsOf(after);
  const patch = Object.fromEntries(
    (Object.keys(next) as (keyof WorkspaceFields)[])
      .filter((field) => JSON.stringify(old[field]) !== JSON.stringify(next[field]))
      .map((field) => [field, next[field]]),
  ) as Partial<WorkspaceFields>;
  return Object.keys(patch).length > 0 ? patch : undefined;
}

export const WORKSPACE_LIMITS = {
  name: WORKSPACE_NAME_MAX,
  vocabulary: WORKSPACE_VOCABULARY_MAX,
  variants: VOCABULARY_VARIANTS_MAX,
  term: VOCABULARY_TERM_MAX,
} as const;

/** Spellings separated by Latin or Arabic commas, without empty ones and repeats. */
export function variantsOf(text: string): string[] {
  const variants = text
    .split(/[,،]/)
    .map((variant) => variant.trim())
    .filter((variant) => variant !== '');
  return [...new Set(variants)];
}

export type TermProblem = 'required' | 'taken' | 'too_many_variants' | 'variant_too_long' | 'full';

/**
 * Adds a term at the end, or says why it cannot: the list is full, the word is empty, too many or too long spellings, or
 * the word is
 * there already (compared after `normalizeArabic`, as the pipeline compares them).
 */
export function addTerm(
  vocabulary: readonly VocabularyTerm[],
  term: Pick<VocabularyTerm, 'term' | 'kind'> & { variants: string },
): { vocabulary: VocabularyTerm[] } | { problem: TermProblem } {
  if (vocabulary.length >= WORKSPACE_VOCABULARY_MAX) return { problem: 'full' };
  const word = term.term.trim();
  if (word === '') return { problem: 'required' };
  const folded = normalizeArabic(word);
  if (vocabulary.some((other) => normalizeArabic(other.term) === folded)) {
    return { problem: 'taken' };
  }
  const variants = variantsOf(term.variants).filter(
    (variant) => normalizeArabic(variant) !== folded,
  );
  if (variants.length > VOCABULARY_VARIANTS_MAX) return { problem: 'too_many_variants' };
  // `vocabularyTermSchema` would refuse the whole save otherwise, without saying which word.
  if (variants.some((variant) => variant.length > VOCABULARY_TERM_MAX)) {
    return { problem: 'variant_too_long' };
  }
  return { vocabulary: [...vocabulary, { term: word, variants, kind: term.kind }] };
}
