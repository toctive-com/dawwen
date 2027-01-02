// SPDX-License-Identifier: AGPL-3.0-only
// The people tools of the agent, server half (E3 F3.2 Behavior 2, E4 F4.4, T4.4-09). The search is the directory's:
// `suggest` of the quick-capture autocomplete, over every name and trusted alias (Arabic fold, person-name fold with
// honorifics off, Franco and sound), so "7assan", "الواد حسن" and «حَسَن» find one person. The writes run the commands of
// the screens: `people.create` (always held for the D-050 card, with the three most similar people), `people.update`
// and `people.merge` (bulk).
import {
  autocompleteEntities,
  type AutocompleteSuggestion,
  type AutocompleteTier,
  buildAutocompleteIndex,
  createPerson,
  isClosedStatus,
  isTrustedAlias,
  itemStatusSchema,
  type Json,
  mergePeople,
  type Row,
  suggest,
  updatePerson,
} from '@dawwen/core';
import { defineTool, type QueryContext } from './define.js';
import { entityRef } from './executor/handles.js';
import {
  createPersonSchema,
  getPersonSchema,
  mergePeopleSchema,
  PEOPLE_SEARCH_LIMIT,
  PERSON_UPDATE_FIELDS,
  searchPeopleSchema,
  updatePersonSchema,
} from './schema/people.js';

/** The similar people a D-050 card offers to merge into. */
export const SIMILAR_PEOPLE = 3;
/** The notes of a person the model reads, in characters. */
const NOTES_SHOWN = 500;

const text = (value: Json | undefined): string => (typeof value === 'string' ? value : '');
const textOrNull = (value: Json | undefined): string | null =>
  typeof value === 'string' ? value : null;
const isLive = (row: Row) => row['deleted_at'] === null;

/** A person the search found. */
export interface FoundPerson {
  id: string;
  name: string;
  nameAlt: string | null;
  relationship: string;
  workspaceIds: readonly string[];
  /** The name that matched, when it is not `name`: an alias or the other spelling. */
  matched: string;
  tier: AutocompleteTier;
}

/**
 * The people whose names match each query, best first (`suggest`): live people, the links of live workspaces, and the
 * aliases that still route and that the owner's words gave (an alias learned from someone else's text waits for the
 * owner, F2.6 Behavior 5). `workspaceId` keeps the people of that business and the personal contacts.
 */
export async function searchPeople(
  { find, now }: Pick<QueryContext, 'find' | 'now'>,
  queries: readonly string[],
  workspaceId: string | null,
  limit: number,
): Promise<FoundPerson[]> {
  const rows = await find('people', { deleted_at: null });
  if (rows.length === 0) return [];
  const rowsOf = new Map(rows.map((row) => [text(row['id']), row]));
  const people = rows.map((row) => ({
    id: text(row['id']),
    display_name: text(row['display_name']),
    name_alt: textOrNull(row['name_alt']),
    last_interaction_at: textOrNull(row['last_interaction_at']),
  }));
  const personWorkspaces = (await find('person_workspaces', { deleted_at: null })).map((row) => ({
    person_id: text(row['person_id']),
    workspace_id: text(row['workspace_id']),
  }));
  const workspaces = (await find('workspaces', { deleted_at: null })).map((row) => ({
    id: text(row['id']),
    name: text(row['name']),
    name_alt: textOrNull(row['name_alt']),
  }));
  const aliases = (await find('entity_aliases', { entity_type: 'person' }))
    .filter((row) =>
      isTrustedAlias({
        source: row['source'] as Parameters<typeof isTrustedAlias>[0]['source'],
        provenance: row['provenance'] as Parameters<typeof isTrustedAlias>[0]['provenance'],
        confirmed_at: row['confirmed_at'],
      }),
    )
    .map((row) => ({
      entity_type: 'person',
      entity_id: text(row['entity_id']),
      alias: text(row['alias']),
      expires_at: textOrNull(row['expires_at']),
    }));
  const index = buildAutocompleteIndex(
    autocompleteEntities({
      people,
      personWorkspaces,
      tags: [],
      workspaces,
      aliases,
      now: Date.parse(now),
    }),
  );
  // The best match of each person over all the queries.
  const best = new Map<string, AutocompleteSuggestion>();
  const order: AutocompleteTier[] = ['exact', 'prefix', 'fuzzy'];
  for (const query of queries) {
    for (const found of suggest(index, { kind: 'person', query, workspaceId, limit })) {
      const known = best.get(found.entity.id);
      if (!known || order.indexOf(found.tier) < order.indexOf(known.tier)) {
        best.set(found.entity.id, found);
      }
    }
  }
  return [...best.values()]
    .sort((a, b) => order.indexOf(a.tier) - order.indexOf(b.tier))
    .slice(0, limit)
    .map(({ entity, tier, matched }) => {
      const row = rowsOf.get(entity.id) ?? {};
      return {
        id: entity.id,
        name: entity.name,
        nameAlt: textOrNull(row['name_alt']),
        relationship: text(row['relationship']),
        workspaceIds: entity.workspaceIds,
        matched,
        tier,
      };
    });
}

export const searchPeopleTool = defineTool(searchPeopleSchema, {
  query: (context, { query, workspace_id }) =>
    searchPeople(context, [query], workspace_id, PEOPLE_SEARCH_LIMIT),
  project: (found) => ({
    people: found.map((person) => ({
      h: entityRef('person', person.id),
      name: person.name,
      name_alt: person.nameAlt,
      relationship: person.relationship,
      businesses: person.workspaceIds.map((id) => entityRef('workspace', id)),
      ...(person.matched === person.name ? {} : { matched: person.matched }),
    })),
  }),
});

/** The roles of a person on items that `people.get` counts, as `item_people.role` names them. */
type ItemRole = 'waiting_on' | 'requester' | 'assignee' | 'mentioned';

interface PersonCard {
  person: Row;
  businesses: { workspaceId: string; roleTitle: string | null }[];
  otherNames: string[];
  openItems: Record<ItemRole, number>;
}

const isOpenItem = (item: Row) => {
  const status = itemStatusSchema.safeParse(item['status']).data;
  return status === undefined || !isClosedStatus(status);
};

async function readPerson(
  { get, find, now }: QueryContext,
  personId: string,
): Promise<PersonCard | null> {
  const person = await get('people', personId);
  if (!person || !isLive(person)) return null;
  const businesses = (await find('person_workspaces', { person_id: personId, deleted_at: null }))
    .sort((a, b) => text(a['workspace_id']).localeCompare(text(b['workspace_id'])))
    .map((link) => ({
      workspaceId: text(link['workspace_id']),
      roleTitle: textOrNull(link['role_title']),
    }));
  const own = [person['display_name'], person['name_alt']];
  // The other names the owner gave: not the variants the server guessed, nor an old name past its days.
  const otherNames = [
    ...new Set(
      (await find('entity_aliases', { entity_type: 'person', entity_id: personId }))
        .filter(
          (alias) =>
            alias['source'] !== 'pipeline' &&
            (alias['expires_at'] === null || text(alias['expires_at']) > now) &&
            !own.includes(alias['alias'] ?? null),
        )
        .map((alias) => text(alias['alias'])),
    ),
  ].sort();
  const openItems = { waiting_on: 0, requester: 0, assignee: 0, mentioned: 0 };
  const items = new Map<string, boolean>();
  for (const link of await find('item_people', { person_id: personId, deleted_at: null })) {
    const itemId = text(link['item_id']);
    if (!items.has(itemId)) {
      const item = await get('items', itemId);
      items.set(itemId, item !== undefined && isLive(item) && isOpenItem(item));
    }
    const role = text(link['role']) as ItemRole;
    if (items.get(itemId) && Object.hasOwn(openItems, role)) openItems[role] += 1;
  }
  return { person, businesses, otherNames, openItems };
}

export const getPersonTool = defineTool(getPersonSchema, {
  query: (context, { person_id }) => readPerson(context, person_id),
  // No phone, email or WhatsApp id: only whether there is one (03-ai §7.4).
  project: (card) => {
    if (!card) return { found: false };
    const { person, businesses, otherNames, openItems } = card;
    const notes = textOrNull(person['notes']);
    return {
      h: entityRef('person', text(person['id'])),
      name: text(person['display_name']),
      name_alt: textOrNull(person['name_alt']),
      other_names: otherNames,
      relationship: text(person['relationship']),
      businesses: businesses.map(({ workspaceId, roleTitle }) => ({
        workspace: entityRef('workspace', workspaceId),
        role_title: roleTitle,
      })),
      notes:
        notes !== null && notes.length > NOTES_SHOWN ? `${notes.slice(0, NOTES_SHOWN)}…` : notes,
      has_phone: person['phone_e164'] !== null,
      has_email: person['email'] !== null,
      has_whatsapp: person['wa_id'] !== null,
      last_interaction_at: textOrNull(person['last_interaction_at']),
      open_items: openItems,
    };
  },
});

/** The id of the row a command made: the change with no `before`. */
const createdIn = (
  changes: readonly { entity_type: string; entity_id: string; before: unknown }[],
) =>
  changes.find(({ entity_type, before }) => entity_type === 'people' && before === null)?.entity_id;

export const createPersonTool = defineTool(createPersonSchema, {
  command: createPerson,
  args: ({ display_name, name_alt, relationship, workspaces, notes }, { newId }) => [
    {
      id: newId(),
      display_name,
      name_alt,
      relationship,
      notes,
      workspaces: workspaces.map(({ workspace_id, role_title }) => ({
        workspace_id,
        ...(role_title === null ? {} : { role_title }),
      })),
    },
  ],
  project: ({ changes }) => {
    const id = createdIn(changes);
    return id === undefined ? { created: null } : { created: entityRef('person', id) };
  },
  // D-050: a new person is never made without the owner's tap, even when they asked for it. The card offers "add"
  // and "the same as…" with the people most like the name, in every business.
  confirm: {
    escalation: 'new_person',
    card: async (context, { display_name, name_alt }) => ({
      kind: 'create_or_merge',
      name: display_name,
      similar: (
        await searchPeople(
          context,
          [display_name, ...(name_alt === null ? [] : [name_alt])],
          null,
          SIMILAR_PEOPLE,
        )
      ).map((person) => ({
        person_id: person.id,
        display_name: person.name,
        matched: person.matched,
        match: person.tier,
      })),
    }),
  },
});

export const updatePersonTool = defineTool(updatePersonSchema, {
  command: updatePerson,
  args: (input) => {
    const patch: Record<string, string | null> = {};
    for (const field of PERSON_UPDATE_FIELDS) {
      const value = input[field];
      if (value === null) continue;
      // "" clears a field that may be empty; the name never is (the schema refuses "").
      patch[field] = value === '' ? null : value;
    }
    return [{ id: input.person_id, patch }];
  },
  project: ({ changes }, { person_id }) => ({
    updated: entityRef('person', person_id),
    fields: [
      ...new Set(
        changes
          .filter(({ entity_type }) => entity_type === 'people')
          .flatMap(({ after }) => Object.keys(after)),
      ),
    ].sort(),
  }),
});

export const mergePeopleTool = defineTool(mergePeopleSchema, {
  command: mergePeople,
  args: ({ into_id, person_ids }) => [{ into: into_id, ids: person_ids }],
  project: (_result, { into_id, person_ids }) => ({
    into: entityRef('person', into_id),
    merged: person_ids.length,
  }),
});

export const PEOPLE_TOOLS = [
  searchPeopleTool,
  getPersonTool,
  createPersonTool,
  updatePersonTool,
  mergePeopleTool,
] as const;
