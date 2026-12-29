// SPDX-License-Identifier: AGPL-3.0-only
// Who adds and removes the other names of a person (E4 F4.4 Behavior 2). Only the server writes `entity_aliases`, so
// `people.addAlias` and `people.removeAlias` of core are online-only commands (T4.4-03), and they reach a screen through
// the online command route `POST /v1/commands` of 02 §4.1, which no task has built yet. Until it exists there is no
// writer, and the names screen shows the names without the add and remove controls (T4.4-06 stays open for it).

/** The two online commands, as the names screen calls them. Both throw when the server refuses or cannot be reached. */
export interface AliasWriter {
  /** `people.addAlias {id, alias}`. A spelling the person has already is no change. */
  add: (personId: string, alias: string) => Promise<void>;
  /** `people.removeAlias {id, alias}`. The names of the person themselves cannot be removed. */
  remove: (personId: string, alias: string) => Promise<void>;
}

/** The writer of this app, or `undefined` while the online route is missing. */
export function useAliasWriter(): AliasWriter | undefined {
  return undefined;
}
