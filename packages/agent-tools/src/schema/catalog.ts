// SPDX-License-Identifier: AGPL-3.0-only
// The client-safe list of tools. Each tool owner (E3 F3.2 canonical catalog, "Implemented in") adds its schema to
// `TOOL_SCHEMAS` and the tool to `TOOLS` of the package root; a test keeps the two lists the same.
import type { AnyToolSchema } from './define.js';
import { ITEM_TOOL_SCHEMAS } from './items.js';
import { PEOPLE_TOOL_SCHEMAS } from './people.js';
import { PROJECT_TOOL_SCHEMAS } from './projects.js';
import { TAG_TOOL_SCHEMAS } from './tags.js';
import { WORKSPACE_TOOL_SCHEMAS } from './workspaces.js';

export interface Catalog<T extends { name: string }> {
  /** In the order they were given. */
  readonly all: readonly T[];
  readonly names: readonly string[];
  get: (name: string) => T | undefined;
  has: (name: string) => boolean;
}

/** A lookup by name over tools or schemas. Throws when two share a name. */
export function catalogOf<T extends { name: string }>(entries: readonly T[]): Catalog<T> {
  const byName = new Map<string, T>();
  for (const entry of entries) {
    if (byName.has(entry.name)) throw new TypeError(`Tool ${entry.name} is defined twice`);
    byName.set(entry.name, entry);
  }
  const all = Object.freeze([...entries]);
  return Object.freeze({
    all,
    names: Object.freeze(all.map(({ name }) => name)),
    get: (name: string) => byName.get(name),
    has: (name: string) => byName.has(name),
  });
}

/** Every tool the agent may be offered, for the screens. */
export const TOOL_SCHEMAS: Catalog<AnyToolSchema> = catalogOf<AnyToolSchema>([
  ...PEOPLE_TOOL_SCHEMAS,
  ...WORKSPACE_TOOL_SCHEMAS,
  ...PROJECT_TOOL_SCHEMAS,
  ...TAG_TOOL_SCHEMAS,
  ...ITEM_TOOL_SCHEMAS,
]);
