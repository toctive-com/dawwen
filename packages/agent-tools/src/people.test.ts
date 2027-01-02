// SPDX-License-Identifier: AGPL-3.0-only
import { createPerson, mergePeople, type Row, updatePerson, type Where } from '@dawwen/core';
import { testId } from '@dawwen/testing';
import { describe, expect, test } from 'vitest';
import type { CallContext, QueryContext } from './define.js';
import {
  createPersonTool,
  getPersonTool,
  mergePeopleTool,
  PEOPLE_TOOLS,
  searchPeopleTool,
  updatePersonTool,
} from './people.js';
import { TOOLS } from './registry.js';
import { type PreviewContext, TOOL_SCHEMAS, type ToolInput } from './schema/index.js';

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const NOW = '2027-01-02T09:00:00.000Z';
const [office, shop] = [testId(901), testId(902)];

const person = (n: number, display_name: string, patch: Row = {}): Row => ({
  id: testId(n),
  display_name,
  name_alt: null,
  relationship: 'staff',
  notes: null,
  phone_e164: null,
  email: null,
  wa_id: null,
  last_interaction_at: null,
  deleted_at: null,
  ...patch,
});

const alias = (n: number, personId: string, text: string, patch: Row = {}): Row => ({
  id: testId(n),
  entity_type: 'person',
  entity_id: personId,
  alias: text,
  source: 'user',
  provenance: 'owner',
  confirmed_at: null,
  expires_at: null,
  ...patch,
});

/** A read context over rows held in memory, as the Repo would give them. */
function contextOf(tables: Record<string, Row[]>): QueryContext {
  const matches = (row: Row, where: Where) =>
    Object.entries(where).every(([key, value]) => (row[key] ?? null) === value);
  return {
    workspaceId: null,
    session: { tenantId: testId(1), userId: testId(2) },
    now: NOW,
    get: (table, id) => Promise.resolve((tables[table] ?? []).find((row) => row['id'] === id)),
    find: (table, where) =>
      Promise.resolve((tables[table] ?? []).filter((row) => matches(row, where))),
  };
}

const hassan = person(1, 'حسن', { phone_e164: '+201012345678', relationship: 'supplier' });
const directory = {
  people: [
    hassan,
    person(2, 'حسين'),
    person(3, 'حسن علي'),
    person(4, 'كريم'),
    person(5, 'حسن القديم', { deleted_at: NOW }),
    person(6, 'محمود'),
  ],
  person_workspaces: [
    { id: testId(701), person_id: testId(1), workspace_id: office, deleted_at: null },
    { id: testId(702), person_id: testId(6), workspace_id: shop, deleted_at: null },
  ],
  workspaces: [
    { id: office, name: 'المكتب', name_alt: null, deleted_at: null },
    { id: shop, name: 'المحل', name_alt: null, deleted_at: null },
  ],
  entity_aliases: [
    alias(801, testId(1), '7assan'),
    alias(802, testId(4), 'الواد كيمو'),
    // Learned from someone else's message and not confirmed: not a name to search by yet.
    alias(803, testId(6), 'حسونة', { source: 'pipeline', provenance: 'external' }),
    // An old name past its days.
    alias(804, testId(2), 'ابو حسن', { expires_at: '2026-01-01T00:00:00.000Z' }),
  ],
};

const t = (locale: 'ar' | 'en'): PreviewContext => ({
  locale,
  t: (key, values) => `${key}${values ? JSON.stringify(values) : ''}`,
});

const call: CallContext = {
  workspaceId: null,
  session: { tenantId: testId(1), userId: testId(2) },
  now: NOW,
  newId: () => testId(500),
};

describe('[T4.4-09] the people tools in the catalog', () => {
  test('are registered with the risk of the canonical table, over the commands of the screens', () => {
    expect(PEOPLE_TOOLS.map(({ name, tier }) => [name, tier])).toEqual([
      ['people.search', 'read'],
      ['people.get', 'read'],
      ['people.create', 'write'],
      ['people.update', 'write'],
      ['people.merge', 'bulk'],
    ]);
    for (const tool of PEOPLE_TOOLS) {
      expect(TOOLS.get(tool.name)).toBe(tool);
      expect(TOOL_SCHEMAS.has(tool.name)).toBe(true);
      expect(tool.scope).toBe('tenant');
    }
    expect(createPersonTool.command).toBe(createPerson);
    expect(updatePersonTool.command).toBe(updatePerson);
    expect(mergePeopleTool.command).toBe(mergePeople);
    // D-050: a new person always asks the owner.
    expect(createPersonTool.confirm?.escalation).toBe('new_person');
  });

  test('ar/en previews name the call', () => {
    expect(
      createPersonTool.describe(
        createPersonTool.input.parse({
          display_name: 'كريم',
          name_alt: null,
          relationship: 'supplier',
          workspaces: [],
          notes: null,
        }),
        t('ar'),
      ),
    ).toBe('tools.people.create{"name":"كريم"}');
    expect(mergePeopleTool.describe({ into_id: 'P1', person_ids: ['P2', 'P3'] }, t('en'))).toBe(
      'tools.people.merge{"count":2}',
    );
    expect(
      updatePersonTool.describe(
        updatePersonTool.input.parse({
          person_id: 'P1',
          display_name: null,
          name_alt: '',
          relationship: 'client',
          notes: null,
        }),
        t('en'),
      ),
    ).toBe('tools.people.update{"count":2}');
  });
});

describe('[T4.4-09] arguments', () => {
  const valid = {
    'people.search': { query: 'حسن', workspace_id: null },
    'people.get': { person_id: 'P1' },
    'people.create': {
      display_name: 'كريم',
      name_alt: 'Karim',
      relationship: 'supplier',
      workspaces: [{ workspace_id: 'W1', role_title: 'مورد الألوميتال' }],
      notes: null,
    },
    'people.update': {
      person_id: 'P1',
      display_name: null,
      name_alt: null,
      relationship: 'client',
      notes: null,
    },
    'people.merge': { into_id: 'P1', person_ids: ['P2'] },
  } as const;

  test.each(PEOPLE_TOOLS.map((tool) => [tool.name, tool] as const))(
    '%s takes its arguments',
    (name, tool) => {
      expect(tool.input.safeParse(valid[name]).success).toBe(true);
    },
  );

  test.each([
    ['people.search', { query: '', workspace_id: null }],
    ['people.search', { query: 'حسن' }],
    ['people.search', { query: 'حسن', workspace_id: office }],
    ['people.get', { person_id: testId(1) }],
    ['people.get', { person_id: 'W1' }],
    ['people.get', { person_id: 'حسن' }],
    ['people.create', { ...valid['people.create'], phone_e164: '+201012345678' }],
    ['people.create', { ...valid['people.create'], display_name: ' ' }],
    ['people.create', { ...valid['people.create'], relationship: 'boss' }],
    ['people.create', { ...valid['people.create'], workspaces: [{ workspace_id: office }] }],
    ['people.update', { ...valid['people.update'], relationship: null }],
    ['people.update', { ...valid['people.update'], email: 'a@example.com' }],
    ['people.merge', { into_id: 'P1', person_ids: [] }],
    [
      'people.merge',
      { into_id: 'P1', person_ids: Array.from({ length: 11 }, (_, i) => `P${i + 2}`) },
    ],
    ['people.merge', { into_id: testId(1), person_ids: ['P2'] }],
  ])('%s refuses %j', (name, args) => {
    const input = TOOLS.get(name)?.input as ToolInput | undefined;
    expect(input?.safeParse(args).success).toBe(false);
  });

  test('people.create runs one people.create with a new id; a business without a role gets none', () => {
    // Handles are resolved to ids before args run.
    const input = {
      ...valid['people.create'],
      workspaces: [
        { workspace_id: office, role_title: null },
        { workspace_id: shop, role_title: 'محاسب' },
      ],
    };
    const args = createPersonTool.args(input, call);
    expect(createPerson.args.safeParse(args[0]).success).toBe(true);
    expect(args).toEqual([
      {
        id: testId(500),
        display_name: 'كريم',
        name_alt: 'Karim',
        relationship: 'supplier',
        notes: null,
        workspaces: [{ workspace_id: office }, { workspace_id: shop, role_title: 'محاسب' }],
      },
    ]);
  });

  test('people.update patches only the fields given; "" clears the other spelling and the notes', () => {
    const args = updatePersonTool.args(
      {
        person_id: testId(1),
        display_name: 'حسن علي',
        name_alt: '',
        relationship: null,
        notes: '',
      },
      call,
    );
    expect(args).toEqual([
      { id: testId(1), patch: { display_name: 'حسن علي', name_alt: null, notes: null } },
    ]);
    expect(updatePerson.args.safeParse(args[0]).success).toBe(true);
  });

  test('people.merge merges the people into the one that stays', () => {
    const args = mergePeopleTool.args({ into_id: testId(1), person_ids: [testId(2)] }, call);
    expect(args).toEqual([{ into: testId(1), ids: [testId(2)] }]);
    expect(mergePeople.args.safeParse(args[0]).success).toBe(true);
  });
});

describe('[T4.4-09] people.search', () => {
  const search = async (query: string, workspace_id: string | null = null) =>
    searchPeopleTool.query(contextOf(directory), { query, workspace_id });

  test('finds by name, alias, Franco and nickname; not the deleted, nor by an untrusted alias', async () => {
    expect((await search('حسن')).map(({ name }) => name)).toEqual(['حسن', 'حسن علي', 'حسين']);
    expect((await search('7assan'))[0]).toMatchObject({ name: 'حسن', matched: '7assan' });
    expect((await search('كيمو'))[0]).toMatchObject({ name: 'كريم', matched: 'الواد كيمو' });
    expect(await search('حسونة')).toEqual([]);
    expect((await search('ابو حسن')).map(({ name }) => name)).not.toContain('حسين');
  });

  test('a business keeps its people and the personal contacts', async () => {
    const names = (await search('م', shop)).map(({ name }) => name);
    expect(names).toContain('محمود');
    expect((await search('حسن', shop)).map(({ name }) => name)).toEqual(['حسن علي', 'حسين']);
  });

  test('the projection names people and businesses by refs, with no id or phone', async () => {
    const projected = searchPeopleTool.project(await search('7assan'), {
      query: '7assan',
      workspace_id: null,
    });
    // The best match first; others that sound alike follow.
    expect((projected as { people: unknown[] }).people[0]).toEqual({
      h: { $handle: 'person', id: testId(1) },
      name: 'حسن',
      name_alt: null,
      relationship: 'supplier',
      businesses: [{ $handle: 'workspace', id: office }],
      matched: '7assan',
    });
    const text = JSON.stringify(projected).replaceAll(/\{"\$handle":"\w+","id":"[^"]+"\}/g, '');
    expect(text).not.toMatch(UUID);
    expect(text).not.toContain('+20');
  });
});

describe('[T4.4-09] people.get', () => {
  const tables = {
    ...directory,
    entity_aliases: [
      ...directory.entity_aliases,
      alias(805, testId(1), 'Hassan', { source: 'pipeline' }),
      alias(806, testId(1), 'حسن', {}),
    ],
    item_people: [
      {
        id: testId(601),
        item_id: testId(401),
        person_id: testId(1),
        role: 'waiting_on',
        deleted_at: null,
      },
      {
        id: testId(602),
        item_id: testId(402),
        person_id: testId(1),
        role: 'waiting_on',
        deleted_at: null,
      },
      {
        id: testId(603),
        item_id: testId(403),
        person_id: testId(1),
        role: 'requester',
        deleted_at: null,
      },
      {
        id: testId(604),
        item_id: testId(401),
        person_id: testId(1),
        role: 'mentioned',
        deleted_at: null,
      },
      {
        id: testId(605),
        item_id: testId(404),
        person_id: testId(1),
        role: 'assignee',
        deleted_at: NOW,
      },
    ],
    items: [
      { id: testId(401), status: 'open', deleted_at: null },
      { id: testId(402), status: 'done', deleted_at: null },
      { id: testId(403), status: null, deleted_at: null },
      { id: testId(404), status: 'open', deleted_at: null },
    ],
  };

  test('reads the person: other names of the owner, businesses, open items by role; no contact values', async () => {
    const card = await getPersonTool.query(contextOf(tables), { person_id: testId(1) });
    const projected = getPersonTool.project(card, { person_id: testId(1) });
    expect(projected).toEqual({
      h: { $handle: 'person', id: testId(1) },
      name: 'حسن',
      name_alt: null,
      other_names: ['7assan'],
      relationship: 'supplier',
      businesses: [{ workspace: { $handle: 'workspace', id: office }, role_title: null }],
      notes: null,
      has_phone: true,
      has_email: false,
      has_whatsapp: false,
      last_interaction_at: null,
      open_items: { waiting_on: 1, requester: 1, assignee: 0, mentioned: 1 },
    });
    expect(JSON.stringify(projected)).not.toContain('+20');
  });

  test('a deleted or unknown person is not found', async () => {
    for (const id of [testId(5), testId(99)]) {
      const card = await getPersonTool.query(contextOf(tables), { person_id: id });
      expect(getPersonTool.project(card, { person_id: id })).toEqual({ found: false });
    }
  });
});

describe('[T4.4-09] people.create: the D-050 card', () => {
  const card = (display_name: string, name_alt: string | null = null) =>
    createPersonTool.confirm?.card(contextOf(directory), {
      display_name,
      name_alt,
      relationship: 'other',
      workspaces: [],
      notes: null,
    });

  test('lists the three people most like the name, in every business', async () => {
    expect(await card('حسن')).toEqual({
      kind: 'create_or_merge',
      name: 'حسن',
      similar: [
        { person_id: testId(1), display_name: 'حسن', matched: 'حسن', match: 'exact' },
        { person_id: testId(3), display_name: 'حسن علي', matched: 'حسن علي', match: 'prefix' },
        { person_id: testId(2), display_name: 'حسين', matched: 'حسين', match: 'fuzzy' },
      ],
    });
  });

  test('matches the other spelling too, and lists no one when no one is alike', async () => {
    expect(await card('Kimo', 'الواد كيمو')).toMatchObject({
      similar: [{ person_id: testId(4), matched: 'الواد كيمو', match: 'exact' }],
    });
    expect(await card('زياد')).toMatchObject({ similar: [] });
  });

  test('the projection is the new person as a ref', () => {
    expect(
      createPersonTool.project(
        {
          changes: [
            { entity_type: 'people', entity_id: testId(500), before: null, after: {} },
            { entity_type: 'person_workspaces', entity_id: testId(501), before: null, after: {} },
          ],
        },
        createPersonTool.input.parse(valid()),
      ),
    ).toEqual({ created: { $handle: 'person', id: testId(500) } });
  });
});

const valid = () => ({
  display_name: 'كريم',
  name_alt: null,
  relationship: 'other',
  workspaces: [],
  notes: null,
});

describe('[T4.4-09] projections of the writes', () => {
  test('people.update names the person and the fields it changed', () => {
    expect(
      updatePersonTool.project(
        {
          changes: [
            {
              entity_type: 'people',
              entity_id: testId(1),
              before: { display_name: 'حسن' },
              after: { display_name: 'حسن علي', notes: null },
            },
          ],
        },
        {
          person_id: testId(1),
          display_name: 'حسن علي',
          name_alt: null,
          relationship: null,
          notes: '',
        },
      ),
    ).toEqual({ updated: { $handle: 'person', id: testId(1) }, fields: ['display_name', 'notes'] });
  });

  test('people.merge names the person that stays and how many went', () => {
    expect(
      mergePeopleTool.project(
        { changes: [] },
        { into_id: testId(1), person_ids: [testId(2), testId(3)] },
      ),
    ).toEqual({ into: { $handle: 'person', id: testId(1) }, merged: 2 });
  });
});
