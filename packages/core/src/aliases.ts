// SPDX-License-Identifier: AGPL-3.0-only
// Which names become aliases (02-architecture §2.6 `entity_aliases`, E4 F4.1 Behavior 3, F4.4 Behavior 2). The server
// writes them while it applies a command; devices only read them, so routing and voice switching find "المطعم",
// "Zayed Kitchen", "el mat3am" and "الواد حسن" before any model.
import type { z } from 'zod';
import type { aliasEntityTypeSchema, aliasProvenanceSchema, aliasSourceSchema } from './enums.js';
import { normalizeArabic } from './text/normalize.js';
import { kunyaOf, normalizePersonName } from './text/person-name.js';

/** `entity_aliases.alias`, in characters: a person's full name (`PERSON_NAME_MAX`) fits. */
export const ALIAS_MAX = 100;
/** A renamed entity keeps its old name as an alias this long, so that old phrasing still routes (F4.1 "Edge cases"). */
export const RENAMED_ALIAS_DAYS = 90;

type AliasEntityType = z.infer<typeof aliasEntityTypeSchema>;
type AliasProvenance = z.infer<typeof aliasProvenanceSchema>;

export interface AliasedTable {
  entity_type: AliasEntityType;
  /** The columns whose text is an alias of the row, the main name first. */
  columns: readonly string[];
  /**
   * The workspace of its aliases. `self`: the row is a workspace. `column`: the row's `workspace_id`, which a move
   * changes. `none`: they are tenant-wide.
   */
  workspace: 'self' | 'column' | 'none';
  /** A kunya in a name ("أبو علي") is an alias of its own (F4.4 Behavior 2). */
  kunya?: boolean;
}

/** By table. Tags join with T4.2-10. */
export const ALIASED_TABLES: Readonly<Record<string, AliasedTable>> = {
  workspaces: { entity_type: 'workspace', columns: ['name', 'name_alt'], workspace: 'self' },
  projects: { entity_type: 'project', columns: ['name'], workspace: 'column' },
  people: {
    entity_type: 'person',
    columns: ['display_name', 'name_alt'],
    workspace: 'none',
    kunya: true,
  },
};

/**
 * `entity_aliases.alias_norm`: the key that matching looks up. A person's name folds with `normalizePersonName`, so that
 * "الواد حسن", "حَسَن" and "حسن" are one key; other names with `normalizeArabic`. Empty: no alias.
 */
export const aliasNormOf = (entityType: AliasEntityType, alias: string): string =>
  entityType === 'person' ? normalizePersonName(alias) : normalizeArabic(alias);

/** The texts of a row that are its aliases, the main name first: its name columns, and the kunya in each. */
export function aliasTextsOf(
  aliased: AliasedTable,
  row: Readonly<Record<string, unknown>>,
): string[] {
  return aliased.columns.flatMap((column) => {
    const value = row[column];
    if (typeof value !== 'string') return [];
    const kunya = aliased.kunya ? kunyaOf(value) : null;
    return kunya ? [value, kunya] : [value];
  });
}

/** What decides whether an alias may be used: `entity_aliases.source`, `provenance` and `confirmed_at`. */
export interface AliasTrust {
  source: z.infer<typeof aliasSourceSchema>;
  provenance: AliasProvenance;
  /** An instant, or null. */
  confirmed_at: unknown;
}

/**
 * The provenance gate of F2.6 Behavior 5 (03-ai §3.4, §7.3 rule 6): an alias that the pipeline first learned from
 * someone else's text (a forwarded message, an email, other speakers in a meeting) is no keyterm, no part of a context
 * pack and no routing signal until the owner confirms it (`alias.confirm`). The owner's own names (`user`), corrections
 * and the variants of names the owner gave are trusted. The SQL of the same rule is `trustedAlias` of `@dawwen/db`.
 */
export const isTrustedAlias = ({ source, provenance, confirmed_at }: AliasTrust): boolean =>
  source !== 'pipeline' ||
  provenance === 'owner' ||
  (confirmed_at !== null && confirmed_at !== undefined);

/**
 * The provenance of an alias that the pipeline learns from a capture (02 §2.6): `owner` from the owner's own words
 * (`self`), `external` when any of the text is someone else's (`external`, `mixed`).
 */
export const aliasProvenanceOf = (capture: 'self' | 'external' | 'mixed'): AliasProvenance =>
  capture === 'self' ? 'owner' : 'external';
