// SPDX-License-Identifier: AGPL-3.0-only
// The people directory as a device holds it (E4 F4.4, T4.4-05): who is there, by which names, in which businesses, and
// what is open with each. Every query reads one table, so the screens join here, where it is tested without SQLite.
import {
  isClosedStatus,
  itemStatusSchema,
  normalizeArabic,
  normalizePersonName,
  personRelationshipSchema,
} from '@dawwen/core';
import type { z } from 'zod';

export type Relationship = z.infer<typeof personRelationshipSchema>;
export const RELATIONSHIPS: readonly Relationship[] = personRelationshipSchema.options;

/** Live people. A deleted one is "Recently deleted" (F4.4 Behavior 8), not the directory. */
export const PEOPLE_QUERY =
  'SELECT id, display_name, name_alt, relationship, notes, last_interaction_at FROM people ' +
  'WHERE deleted_at IS NULL';

/**
 * The person of the page and of the editors, with the numbers to call and message. Only a live one: a deleted person's
 * page, editor and names screen all say they are not here (F4.4 Behavior 8).
 */
export const PERSON_QUERY =
  'SELECT id, display_name, name_alt, relationship, notes, last_interaction_at, phone_e164, email, wa_id ' +
  'FROM people WHERE id = ? AND deleted_at IS NULL';

/** Which businesses each person works with. */
export const PERSON_WORKSPACES_QUERY =
  'SELECT person_id, workspace_id, role_title FROM person_workspaces WHERE deleted_at IS NULL';

/**
 * Every name a person is called by (F4.4 Behavior 2). The server writes them, so a person made on this device offline
 * has none until it syncs: the search also reads the names of the row itself.
 */
export const PERSON_ALIASES_QUERY =
  "SELECT entity_id, alias, alias_norm, source, expires_at FROM entity_aliases WHERE entity_type = 'person'";

/** The workspaces a person can be linked to, archived ones too: an old link still names its business. */
export const LINKABLE_WORKSPACES_QUERY =
  'SELECT id, name, kind, color, icon FROM workspaces WHERE deleted_at IS NULL ORDER BY sort_key, id';

/** The workspaces the editor chooses from, with whether each is archived (`businessChoices` of person-form.ts). */
export const EDITOR_WORKSPACES_QUERY =
  'SELECT id, name, kind, color, icon, archived_at FROM workspaces WHERE deleted_at IS NULL ' +
  'ORDER BY sort_key, id';

/** The links of people to items, for the "waiting" count and filter of the list. */
export const WAITING_LINKS_QUERY =
  "SELECT item_id, person_id, role FROM item_people WHERE role = 'waiting_on' AND deleted_at IS NULL";

/** The items behind those links, with their status. */
export const WAITING_ITEMS_QUERY =
  'SELECT id, status FROM items WHERE deleted_at IS NULL AND id IN ' +
  "(SELECT item_id FROM item_people WHERE role = 'waiting_on' AND deleted_at IS NULL)";

/** The links of one person to items, in every role. */
export const PERSON_LINKS_QUERY =
  'SELECT item_id, person_id, role FROM item_people WHERE person_id = ? AND deleted_at IS NULL';

/** The items of one person, across all businesses (AC 5): the page does not follow the active scope. */
export const PERSON_ITEMS_QUERY =
  'SELECT id, workspace_id, type, title, status, due_date, created_at, updated_at FROM items ' +
  'WHERE deleted_at IS NULL AND id IN ' +
  '(SELECT item_id FROM item_people WHERE person_id = ? AND deleted_at IS NULL)';

export interface PersonRow {
  id: string;
  display_name: string;
  name_alt: string | null;
  relationship: string;
  notes: string | null;
  last_interaction_at: string | null;
}

/** A row of `PERSON_QUERY`. */
export interface PersonDetailRow extends PersonRow {
  phone_e164: string | null;
  email: string | null;
  wa_id: string | null;
}

export interface PersonWorkspaceRow {
  person_id: string;
  workspace_id: string;
  role_title: string | null;
}

export interface AliasRow {
  entity_id: string;
  alias: string;
  alias_norm: string;
  /** `pipeline`: a variant the server generated or learned ("Hassan" of «حسن», F2.6 Behavior 5). */
  source: string;
  expires_at: string | null;
}

export interface LinkRow {
  item_id: string;
  person_id: string;
  role: string;
}

export interface ItemRow {
  id: string;
  workspace_id: string;
  type: string;
  title: string;
  status: string | null;
  due_date: string | null;
  created_at: string | null;
  updated_at: string | null;
}

export interface DirectoryEntry {
  id: string;
  name: string;
  nameAlt: string | null;
  relationship: Relationship;
  workspaceIds: string[];
  /** The other names, as the user wrote them, for the page: not the variants the server generated. */
  aliases: string[];
  /** What a query is compared with: every name, folded two ways. */
  keys: string[];
  /** Open items that wait on this person. */
  waiting: number;
}

/** An unknown value from an older or newer server is `other`, so a row never breaks the list. */
export const relationshipOf = (value: string): Relationship =>
  personRelationshipSchema.safeParse(value).data ?? 'other';

/** An alias still in use: a renamed name stays an alias for a while (F4.1 "Edge cases"), then it stops matching. */
export const isLiveAlias = (alias: Pick<AliasRow, 'expires_at'>, now: number): boolean =>
  alias.expires_at === null || !(Date.parse(alias.expires_at) <= now);

/**
 * Both folds of a name: as a person's name (honorifics off, Franco digits and Latin spellings folded, "الواد حسن" →
 * "حسن", "Mohammed" → "mohamed") and as plain text, so that a half-typed "7a" still finds "7assan".
 */
export function keysOf(name: string): string[] {
  return [...new Set([normalizePersonName(name), normalizeArabic(name)].filter(Boolean))];
}

/** Open: not done or cancelled, and not deleted (the queries leave those out). A note has no status and is open. */
export function isOpenItem(item: Pick<ItemRow, 'status'>): boolean {
  const status = itemStatusSchema.safeParse(item.status).data;
  return status === undefined || !isClosedStatus(status);
}

export function buildDirectory({
  people,
  links,
  aliases,
  waitingLinks,
  waitingItems,
  now,
}: {
  people: readonly PersonRow[];
  links: readonly PersonWorkspaceRow[];
  aliases: readonly AliasRow[];
  waitingLinks: readonly LinkRow[];
  waitingItems: readonly Pick<ItemRow, 'id' | 'status'>[];
  now: number;
}): DirectoryEntry[] {
  const workspacesOf = groupBy(links, (link) => link.person_id);
  const aliasesOf = groupBy(
    aliases.filter((alias) => isLiveAlias(alias, now)),
    (alias) => alias.entity_id,
  );
  const openItems = new Set(waitingItems.filter(isOpenItem).map((item) => item.id));
  const waitingOf = new Map<string, Set<string>>();
  for (const link of waitingLinks) {
    if (link.role !== 'waiting_on' || !openItems.has(link.item_id)) continue;
    const items = waitingOf.get(link.person_id) ?? new Set<string>();
    items.add(link.item_id);
    waitingOf.set(link.person_id, items);
  }
  return people.map((person) => {
    const own = [person.display_name, person.name_alt].filter((name): name is string => !!name);
    const named = aliasesOf.get(person.id) ?? [];
    const otherNames = [
      ...new Set(
        named
          .filter((alias) => alias.source !== 'pipeline')
          .map((alias) => alias.alias)
          .filter((alias) => !own.includes(alias)),
      ),
    ];
    // The search still finds a person by every variant.
    const keys = new Set([
      ...own.flatMap(keysOf),
      ...named.flatMap((alias) => keysOf(alias.alias)),
      ...named.map((alias) => alias.alias_norm).filter(Boolean),
    ]);
    return {
      id: person.id,
      name: person.display_name,
      nameAlt: person.name_alt,
      relationship: relationshipOf(person.relationship),
      workspaceIds: [...new Set((workspacesOf.get(person.id) ?? []).map((l) => l.workspace_id))],
      aliases: otherNames,
      keys: [...keys],
      waiting: waitingOf.get(person.id)?.size ?? 0,
    };
  });
}

export interface DirectoryFilter {
  query: string;
  relationship: Relationship | null;
  /** A workspace id. The personal workspace also holds the people linked to no business (F4.4 "Edge cases"). */
  workspaceId: string | null;
  personalWorkspaceId: string | null;
  /** `?filter=waiting`: only people with something open waiting on them. */
  isWaiting: boolean;
}

export const NO_FILTER: DirectoryFilter = {
  query: '',
  relationship: null,
  workspaceId: null,
  personalWorkspaceId: null,
  isWaiting: false,
};

/** Whether a typed query names the person: any of the names, written in Arabic, Latin or Franco, contains it. */
export function matchesQuery(entry: Pick<DirectoryEntry, 'keys'>, query: string): boolean {
  const wanted = keysOf(query.trim());
  if (wanted.length === 0) return true;
  return wanted.some((part) => entry.keys.some((key) => key.includes(part)));
}

export function filterDirectory(
  entries: readonly DirectoryEntry[],
  filter: DirectoryFilter,
  locale: string,
): DirectoryEntry[] {
  const collator = new Intl.Collator(locale, { sensitivity: 'base', numeric: true });
  return entries
    .filter((entry) => {
      if (filter.isWaiting && entry.waiting === 0) return false;
      if (filter.relationship && entry.relationship !== filter.relationship) return false;
      if (filter.workspaceId) {
        const isPersonal =
          filter.workspaceId === filter.personalWorkspaceId && entry.workspaceIds.length === 0;
        if (!isPersonal && !entry.workspaceIds.includes(filter.workspaceId)) return false;
      }
      return matchesQuery(entry, filter.query);
    })
    .sort((a, b) => collator.compare(a.name, b.name) || a.id.localeCompare(b.id));
}

export const isFiltered = (filter: DirectoryFilter): boolean =>
  filter.query.trim() !== '' ||
  filter.relationship !== null ||
  filter.workspaceId !== null ||
  filter.isWaiting;

/** The sections of the page that list items (F4.4 Behavior 5), by the role of the person on them. */
export type ItemSectionId = 'waiting' | 'owed' | 'assigned' | 'mentioned';

export const SECTION_ROLES: Readonly<Record<ItemSectionId, string>> = {
  waiting: 'waiting_on',
  owed: 'requester',
  assigned: 'assignee',
  mentioned: 'mentioned',
};

/** How many recent mentions the page shows. */
export const RECENT_MENTIONS = 10;

/**
 * The items of each section. Waiting, owed and assigned list what is open, the nearest due date first; mentioned lists
 * the latest mentions, open or not. An item where the person has two roles is in both sections.
 */
export function sectionItems(
  links: readonly LinkRow[],
  items: readonly ItemRow[],
  personId: string,
): Record<ItemSectionId, ItemRow[]> {
  const byId = new Map(items.map((item) => [item.id, item]));
  const of = (role: string) => {
    const ids = new Set(
      links.filter((l) => l.person_id === personId && l.role === role).map((l) => l.item_id),
    );
    return [...ids].map((id) => byId.get(id)).filter((item): item is ItemRow => !!item);
  };
  const open = (role: string) => of(role).filter(isOpenItem).sort(byDueDate);
  return {
    waiting: open(SECTION_ROLES.waiting),
    owed: open(SECTION_ROLES.owed),
    assigned: open(SECTION_ROLES.assigned),
    mentioned: of(SECTION_ROLES.mentioned).sort(byLatest).slice(0, RECENT_MENTIONS),
  };
}

function byDueDate(a: ItemRow, b: ItemRow): number {
  if (a.due_date !== b.due_date) {
    if (a.due_date === null) return 1;
    if (b.due_date === null) return -1;
    return a.due_date < b.due_date ? -1 : 1;
  }
  return (a.created_at ?? '').localeCompare(b.created_at ?? '') || a.id.localeCompare(b.id);
}

function byLatest(a: ItemRow, b: ItemRow): number {
  const at = (item: ItemRow) => item.updated_at ?? item.created_at ?? '';
  return at(b).localeCompare(at(a)) || a.id.localeCompare(b.id);
}

function groupBy<T>(rows: readonly T[], key: (row: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const group = groups.get(key(row));
    if (group) group.push(row);
    else groups.set(key(row), [row]);
  }
  return groups;
}
