// SPDX-License-Identifier: AGPL-3.0-only
// Which names become aliases (02-architecture §2.6 `entity_aliases`, E4 F4.1 Behavior 3). The server writes them while it
// applies a command; devices only read them, so routing and voice switching find "المطعم", "Zayed Kitchen" and
// "el mat3am" before any model.
import type { z } from 'zod';
import type { aliasEntityTypeSchema } from './enums.js';

/** `entity_aliases.alias`, in characters: a person's full name (`PERSON_NAME_MAX`) fits. */
export const ALIAS_MAX = 100;
/** A renamed entity keeps its old name as an alias this long, so that old phrasing still routes (F4.1 "Edge cases"). */
export const RENAMED_ALIAS_DAYS = 90;

export interface AliasedTable {
  entity_type: z.infer<typeof aliasEntityTypeSchema>;
  /** The columns whose text is an alias of the row, the main name first. */
  columns: readonly string[];
  /** `self`: the row is a workspace, and its aliases go with it. `none`: they are tenant-wide. */
  workspace: 'self' | 'none';
}

/** By table. People (T4.4-03), projects and tags (T4.2-10) join with their tasks. */
export const ALIASED_TABLES: Readonly<Record<string, AliasedTable>> = {
  workspaces: { entity_type: 'workspace', columns: ['name', 'name_alt'], workspace: 'self' },
};
