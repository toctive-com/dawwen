// SPDX-License-Identifier: AGPL-3.0-only
// The names of one person, for the names screen (E4 F4.4 Behavior 2, T4.4-06): those that come from the person's own
// names, which only a rename changes, and the other names and nicknames, which the owner adds and removes. Matching keys
// are `alias_norm` (`aliasNormOf`), so "الواد حسن" and "حسن" are one name.
import { ALIAS_MAX, ALIASED_TABLES, aliasNormOf, aliasTextsOf } from '@dawwen/core';
import { type AliasRow, isLiveAlias } from './directory';

export interface ShownName {
  alias: string;
  norm: string;
  /** An old name after a rename, which routes until its end (F4.1 "Edge cases"). */
  isOld: boolean;
}

export interface PersonNames {
  /** The display name, the other spelling, and the kunya in each: the server keeps these as aliases. */
  own: string[];
  /** Every other live alias, in the order the owner reads them. */
  others: ShownName[];
}

/** The columns that name a person; core defines them, this only stands in if it ever stops to. */
const PERSON_ALIASES = ALIASED_TABLES['people'] ?? {
  entity_type: 'person',
  columns: ['display_name', 'name_alt'],
  workspace: 'none',
  kunya: true,
};

/** The aliases of the person, split. An expired alias, such as one removed or of a deleted person, is not shown. */
export function namesOf(
  person: { id: string; display_name: string; name_alt: string | null },
  aliases: readonly AliasRow[],
  now: number,
  locale: string,
): PersonNames {
  const own = [...new Set(aliasTextsOf(PERSON_ALIASES, person))];
  const ownNorms = new Set(own.map((name) => aliasNormOf('person', name)));
  const seen = new Set<string>();
  const others: ShownName[] = [];
  for (const row of aliases) {
    if (row.entity_id !== person.id || !isLiveAlias(row, now)) continue;
    const norm = row.alias_norm || aliasNormOf('person', row.alias);
    if (ownNorms.has(norm) || seen.has(norm)) continue;
    seen.add(norm);
    others.push({ alias: row.alias, norm, isOld: row.expires_at !== null });
  }
  const collator = new Intl.Collator(locale, { sensitivity: 'base', numeric: true });
  others.sort((a, b) => Number(a.isOld) - Number(b.isOld) || collator.compare(a.alias, b.alias));
  return { own, others };
}

export type NewAliasProblem = 'required' | 'too_long' | 'exists';

/**
 * Why a typed name cannot be added, or `null`. A name the person has already, in any spelling that folds to it, is
 * `exists`: the server would make no change, and the owner should know why nothing appeared.
 */
export function newAliasProblem(typed: string, names: PersonNames): NewAliasProblem | null {
  const alias = typed.trim();
  if (alias === '') return 'required';
  if (alias.length > ALIAS_MAX) return 'too_long';
  const norm = aliasNormOf('person', alias);
  // A name of only honorifics ("الحاج") folds to nothing: no key to match, so no name.
  if (norm === '') return 'required';
  const known = [
    ...names.own.map((name) => aliasNormOf('person', name)),
    ...names.others.filter((name) => !name.isOld).map((name) => name.norm),
  ];
  return known.includes(norm) ? 'exists' : null;
}
