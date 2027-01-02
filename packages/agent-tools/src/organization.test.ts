// SPDX-License-Identifier: AGPL-3.0-only
// The tools of F4.2 (T4.2-11): projects.list/create/update/move, tags.apply/remove and items.set_status. Their risk, their
// ar/en previews (their keys in both catalogs), their arguments, and the command calls they turn into.
import { readFileSync } from 'node:fs';
import {
  applyTag,
  CommandError,
  createProject,
  createTag,
  moveProject,
  type ProjectStatus,
  type Row,
  removeTag,
  setProjectStatus,
  setStatus,
  updateProject,
  type Where,
} from '@dawwen/core';
import { testId } from '@dawwen/testing';
import { describe, expect, test } from 'vitest';
import type { ZodType } from 'zod';
import { type AnyTool, type CallContext, commandCallsOf } from './define.js';
import { ITEM_TOOLS, setItemStatusTool } from './items.js';
import {
  createProjectTool,
  listProjectsTool,
  moveProjectTool,
  PROJECT_TOOLS,
  updateProjectTool,
} from './projects.js';
import { TOOLS } from './registry.js';
import {
  type PreviewContext,
  type PreviewLocale,
  riskOf,
  TOOL_SCHEMAS,
  type ToolInput,
} from './schema/index.js';
import { applyTagTool, removeTagTool, TAG_TOOLS } from './tags.js';

const NOW = '2027-01-02T09:00:00.000Z';
const [office, shop, gone] = [testId(901), testId(902), testId(903)];
const TOOLS_OF_F42 = [...PROJECT_TOOLS, ...TAG_TOOLS, ...ITEM_TOOLS] as const;

/** A read context over rows held in memory, as the Repo would give them. */
function contextOf(tables: Record<string, Row[]>, workspaceId: string | null = null): CallContext {
  const matches = (row: Row, where: Where) =>
    Object.entries(where).every(([key, value]) => (row[key] ?? null) === value);
  let next = 500;
  return {
    workspaceId,
    session: { tenantId: testId(1), userId: testId(2) },
    now: NOW,
    get: (table, id) => Promise.resolve((tables[table] ?? []).find((row) => row['id'] === id)),
    find: (table, where) =>
      Promise.resolve((tables[table] ?? []).filter((row) => matches(row, where))),
    newId: () => testId((next += 1)),
  };
}

/**
 * The messages of the catalogs, read as files: this package may not import `@dawwen/i18n` (architecture rule 4), whose
 * tests render these same messages (`tools.test.ts`).
 */
const catalogs = Object.fromEntries(
  (['ar', 'en'] as const).map((locale) => {
    const messages: Record<string, string> = {};
    for (const family of ['tools', 'items', 'projects']) {
      const file = new URL(`../../i18n/catalogs/${locale}/${family}.json`, import.meta.url);
      const entries = JSON.parse(readFileSync(file, 'utf8')) as Record<string, string>;
      for (const [key, message] of Object.entries(entries)) messages[`${family}.${key}`] = message;
    }
    return [locale, messages];
  }),
) as Record<PreviewLocale, Record<string, string>>;

/** A translator that shows the key and its values, and reports a key missing from the catalog of its language. */
function previewOf(locale: PreviewLocale, missing: string[] = []): PreviewContext {
  return {
    locale,
    t: (key, values) => {
      if (catalogs[locale][key] === undefined) missing.push(`${locale}:${key}`);
      return `${key}${values ? JSON.stringify(values) : ''}`;
    },
  };
}

const both = <Tool extends AnyTool>(tool: Tool, input: unknown) => {
  const parsed = (tool.input as ToolInput).parse(input);
  return {
    ar: tool.describe(parsed, previewOf('ar')),
    en: tool.describe(parsed, previewOf('en')),
  };
};

const handles = (kind: string, n: number) => Array.from({ length: n }, (_, i) => `${kind}${i + 1}`);

const project = (n: number, patch: Row = {}): Row => ({
  id: testId(n),
  workspace_id: office,
  group_id: null,
  name: `مشروع ${n}`,
  status: 'active',
  target_date: null,
  sort_key: 'a0',
  deleted_at: null,
  ...patch,
});

const item = (n: number, patch: Row = {}): Row => ({
  id: testId(n),
  workspace_id: office,
  project_id: null,
  status: 'todo',
  deleted_at: null,
  ...patch,
});

const tag = (n: number, name: string, workspace_id: string | null, patch: Row = {}): Row => ({
  id: testId(n),
  workspace_id,
  name,
  deleted_at: null,
  ...patch,
});

describe('[T4.2-11] the F4.2 tools in the catalog', () => {
  test('are registered with the risk of the canonical table, over the commands of the screens', () => {
    expect(TOOLS_OF_F42.map(({ name, tier }) => [name, tier])).toEqual([
      ['projects.list', 'read'],
      ['projects.create', 'write'],
      ['projects.update', 'write'],
      ['projects.move', 'bulk'],
      ['tags.apply', 'write'],
      ['tags.remove', 'write'],
      ['items.set_status', 'write'],
    ]);
    for (const tool of TOOLS_OF_F42) {
      expect(TOOLS.get(tool.name)).toBe(tool);
      expect(TOOL_SCHEMAS.get(tool.name)?.input).toBe(tool.input);
    }
    expect([createProjectTool.command, createProjectTool.also]).toEqual([
      createProject,
      [updateProject],
    ]);
    expect([updateProjectTool.command, updateProjectTool.also]).toEqual([
      updateProject,
      [setProjectStatus],
    ]);
    expect(moveProjectTool.command).toBe(moveProject);
    expect([applyTagTool.command, applyTagTool.also]).toEqual([applyTag, [createTag]]);
    expect(removeTagTool.command).toBe(removeTag);
    expect(setItemStatusTool.command).toBe(setStatus);
  });

  test('items.set_priority is retired: a priority goes through items.update (F3.2)', () => {
    expect(TOOLS.has('items.set_priority')).toBe(false);
    expect(TOOL_SCHEMAS.has('items.set_priority')).toBe(false);
  });

  test('more than five items, an archive, and every project move are bulk', () => {
    const risk = (tool: AnyTool, input: unknown) =>
      riskOf(tool, (tool.input as ToolInput).parse(input), { workspaceId: office });
    const status = (n: number) => ({ item_ids: handles('I', n), status: 'done' });
    expect(risk(setItemStatusTool, status(5))).toBe('write');
    expect(risk(setItemStatusTool, status(6))).toBe('bulk');
    // A handle given twice is one item: six copies of one handle are not bulk.
    const same = { item_ids: Array.from({ length: 6 }, () => 'I1'), status: 'done' };
    expect(risk(setItemStatusTool, same)).toBe('write');
    expect(risk(applyTagTool, { item_ids: ['I1', 'I1', 'I1', 'I1', 'I1', 'I1'], tag: 'س' })).toBe(
      'write',
    );
    expect(risk(removeTagTool, { item_ids: [...handles('I', 5), 'I1'], tag: 'س' })).toBe('write');
    const tagged = (n: number) => ({ item_ids: handles('I', n), tag: 'ضرايب' });
    expect(risk(applyTagTool, tagged(1))).toBe('write');
    expect(risk(applyTagTool, tagged(6))).toBe('bulk');
    expect(risk(removeTagTool, tagged(6))).toBe('bulk');
    const update = { project_id: 'J1', name: null, description: null, target_date: null };
    expect(risk(updateProjectTool, { ...update, status: 'archived' })).toBe('bulk');
    expect(risk(updateProjectTool, { ...update, status: 'done' })).toBe('write');
    expect(risk(updateProjectTool, { ...update, name: 'جديد', status: null })).toBe('write');
    expect(risk(moveProjectTool, { project_id: 'J1', workspace_id: 'W2' })).toBe('bulk');
  });
});

describe('[T4.2-11] ar/en previews', () => {
  test('a status change counts the items and names the label of the status chip (D-061)', () => {
    const preview = (n: number, status: string) =>
      both(setItemStatusTool, { item_ids: handles('I', n), status });
    expect(preview(3, 'in_progress')).toEqual({
      ar: 'tools.items.set_status{"count":3,"status":"items.status_in_progress"}',
      en: 'tools.items.set_status{"count":3,"status":"items.status_in_progress"}',
    });
    // A handle given twice is counted once.
    expect(both(setItemStatusTool, { item_ids: ['I1', 'I1', 'I2'], status: 'done' }).en).toBe(
      'tools.items.set_status{"count":2,"status":"items.status_done"}',
    );
    // `inbox` is named by the chip's label, «مش متصنّف / Unfiled», never by the tab's (F4.2 Behavior 3).
    expect(preview(1, 'inbox').ar).toBe(
      'tools.items.set_status{"count":1,"status":"items.status_inbox"}',
    );
  });

  test('the project tools', () => {
    expect(both(listProjectsTool, { workspace_id: null, statuses: null }).ar).toBe(
      'tools.projects.list',
    );
    expect(
      both(createProjectTool, {
        workspace_id: 'W1',
        name: 'افتتاح فرع التجمع',
        description: null,
        target_date: null,
      }).en,
    ).toBe('tools.projects.create{"name":"افتتاح فرع التجمع"}');
    const update = { project_id: 'J1', name: null, description: null, target_date: null };
    // A status change names the status; an edit counts its fields.
    expect(both(updateProjectTool, { ...update, status: 'archived' }).ar).toBe(
      'tools.projects.set_status{"status":"projects.status_archived"}',
    );
    expect(
      both(updateProjectTool, { ...update, name: 'الحملة', target_date: '', status: null }).en,
    ).toBe('tools.projects.update{"count":2}');
    // An archive held as bulk names the rename that comes with it: the owner approves all of it.
    expect(both(updateProjectTool, { ...update, name: 'الحملة', status: 'archived' })).toEqual({
      ar: 'tools.projects.update_and_set_status{"count":1,"status":"projects.status_archived"}',
      en: 'tools.projects.update_and_set_status{"count":1,"status":"projects.status_archived"}',
    });
    expect(both(moveProjectTool, { project_id: 'J1', workspace_id: 'W2' }).en).toBe(
      'tools.projects.move',
    );
  });

  test('the tag tools count the items and name the tag without its #', () => {
    expect(both(applyTagTool, { item_ids: ['I1', 'I2', 'I2'], tag: '#ضرايب' }).ar).toBe(
      'tools.tags.apply{"count":2,"tag":"ضرايب"}',
    );
    expect(both(removeTagTool, { item_ids: handles('I', 3), tag: 'موردين' }).en).toBe(
      'tools.tags.remove{"count":3,"tag":"موردين"}',
    );
  });

  test('every message of every tool is in both catalogs', () => {
    const problems: string[] = [];
    const inputs: [AnyTool, object][] = [
      [listProjectsTool, { workspace_id: null, statuses: ['done'] }],
      [createProjectTool, { workspace_id: null, name: 'س', description: null, target_date: null }],
      [
        updateProjectTool,
        { project_id: 'J1', name: 'س', description: null, target_date: null, status: null },
      ],
      [moveProjectTool, { project_id: 'J1', workspace_id: 'W1' }],
      [applyTagTool, { item_ids: ['I1'], tag: 'س' }],
      [removeTagTool, { item_ids: ['I1'], tag: 'س' }],
      ...['active', 'paused', 'done', 'archived'].map((status): [AnyTool, object] => [
        updateProjectTool,
        { project_id: 'J1', name: null, description: null, target_date: null, status },
      ]),
      [
        updateProjectTool,
        { project_id: 'J1', name: 'س', description: null, target_date: null, status: 'archived' },
      ],
      ...['inbox', 'todo', 'in_progress', 'waiting', 'done', 'cancelled', 'someday'].map(
        (status): [AnyTool, object] => [setItemStatusTool, { item_ids: ['I1'], status }],
      ),
    ];
    for (const locale of ['ar', 'en'] as const) {
      for (const [tool, input] of inputs) {
        tool.describe((tool.input as ToolInput).parse(input), previewOf(locale, problems));
      }
    }
    expect(problems).toEqual([]);
  });
});

describe('[T4.2-11] arguments', () => {
  const valid = {
    'projects.list': { workspace_id: 'W1', statuses: ['active', 'done'] },
    'projects.create': {
      workspace_id: null,
      name: 'افتتاح فرع التجمع',
      description: 'الفرع الجديد',
      target_date: '2027-03-01',
    },
    'projects.update': {
      project_id: 'J1',
      name: null,
      description: '',
      target_date: null,
      status: 'paused',
    },
    'projects.move': { project_id: 'J1', workspace_id: 'W2' },
    'tags.apply': { item_ids: ['I1', 'I2'], tag: 'ضرايب' },
    'tags.remove': { item_ids: ['I1'], tag: '#موردين' },
    'items.set_status': { item_ids: ['I1'], status: 'waiting' },
  } as const;

  test.each(TOOLS_OF_F42.map((tool) => [tool.name, tool] as const))(
    '%s takes its arguments',
    (name, tool) => {
      expect((tool.input as ToolInput).safeParse(valid[name]).success).toBe(true);
    },
  );

  test.each([
    ['projects.list', { workspace_id: null, statuses: [] }],
    ['projects.list', { workspace_id: null }],
    ['projects.list', { workspace_id: office, statuses: null }],
    ['projects.create', { ...valid['projects.create'], name: ' ' }],
    ['projects.create', { ...valid['projects.create'], target_date: 'بكرة' }],
    ['projects.create', { ...valid['projects.create'], workspace_id: 'J1' }],
    ['projects.create', { ...valid['projects.create'], sort_key: 'a0' }],
    [
      'projects.update',
      { project_id: 'J1', name: null, description: null, target_date: null, status: null },
    ],
    ['projects.update', { ...valid['projects.update'], status: 'deleted' }],
    ['projects.update', { ...valid['projects.update'], project_id: testId(1) }],
    ['projects.update', { ...valid['projects.update'], workspace_id: 'W1' }],
    ['projects.move', { project_id: 'J1', workspace_id: null }],
    ['projects.move', { project_id: 'J1', workspace_id: 'W2', group_id: null }],
    ['tags.apply', { item_ids: [], tag: 'ضرايب' }],
    ['tags.apply', { item_ids: handles('I', 51), tag: 'ضرايب' }],
    ['tags.apply', { item_ids: ['I1'], tag: '' }],
    ['tags.apply', { item_ids: ['I1'], tag_id: 'T1' }],
    ['tags.remove', { item_ids: ['P1'], tag: 'ضرايب' }],
    ['items.set_status', { item_ids: ['I1'], status: 'open' }],
    ['items.set_status', { item_ids: ['I1'], status: 'done', priority: 1 }],
    ['items.set_status', { item_ids: [testId(1)], status: 'done' }],
  ])('%s refuses %j', (name, args) => {
    expect((TOOLS.get(name)?.input as ToolInput).safeParse(args).success).toBe(false);
  });
});

describe('[T4.2-11] items.set_status', () => {
  test('one items.setStatus per item, once each, all valid for the command', async () => {
    const calls = await commandCallsOf(
      setItemStatusTool,
      { item_ids: [testId(1), testId(2), testId(1)], status: 'in_progress' },
      contextOf({}),
    );
    expect(calls).toEqual([
      { command: setStatus, args: { id: testId(1), status: 'in_progress' } },
      { command: setStatus, args: { id: testId(2), status: 'in_progress' } },
    ]);
    for (const { args } of calls) expect(setStatus.args.safeParse(args).success).toBe(true);
  });

  test('the result names the items that changed and those already in that status', () => {
    const change = (id: string, after: Row) => ({
      entity_type: 'items',
      entity_id: id,
      before: {},
      after,
    });
    expect(
      setItemStatusTool.project(
        { changes: [change(testId(1), { status: 'done', completed_at: NOW })] },
        { item_ids: [testId(1), testId(2)], status: 'done' },
      ),
    ).toEqual({
      status: 'done',
      changed: [{ $handle: 'item', id: testId(1) }],
      unchanged: [{ $handle: 'item', id: testId(2) }],
    });
  });
});

describe('[T4.2-11] projects.list', () => {
  const tables = {
    workspaces: [
      { id: office, deleted_at: null },
      { id: shop, deleted_at: null },
      { id: gone, deleted_at: NOW },
    ],
    project_groups: [{ id: testId(601), name: 'الفروع', deleted_at: null }],
    projects: [
      project(1, { sort_key: 'b0', group_id: testId(601), target_date: '2027-03-01' }),
      project(2, { sort_key: 'a0', status: 'paused' }),
      project(3, { status: 'done' }),
      project(4, { status: 'archived' }),
      project(5, { deleted_at: NOW }),
      project(6, { workspace_id: shop }),
      project(7, { workspace_id: gone }),
    ],
    items: [
      item(11, { project_id: testId(1), status: 'todo' }),
      item(12, { project_id: testId(1), status: 'waiting' }),
      item(13, { project_id: testId(1), status: 'done' }),
      item(14, { project_id: testId(1), status: 'cancelled' }),
      item(15, { project_id: testId(1), status: 'todo', deleted_at: NOW }),
      item(16, { project_id: testId(1), status: null }),
    ],
  };
  // Handles are resolved to ids before the query runs.
  const list = async (workspace_id: string | null, statuses: ProjectStatus[] | null = null) => {
    const input = { workspace_id, statuses };
    return listProjectsTool.project(await listProjectsTool.query(contextOf(tables), input), input);
  };

  test('the open projects of every live business, in the order of each list, with counts', async () => {
    expect(await list(null)).toEqual({
      projects: [
        {
          h: { $handle: 'project', id: testId(2) },
          name: 'مشروع 2',
          status: 'paused',
          business: { $handle: 'workspace', id: office },
          group: null,
          target_date: null,
          items: { open: 0, done: 0 },
        },
        {
          h: { $handle: 'project', id: testId(1) },
          name: 'مشروع 1',
          status: 'active',
          business: { $handle: 'workspace', id: office },
          group: 'الفروع',
          target_date: '2027-03-01',
          // A note has no status and is open; a cancelled item is neither (F4.2 Behavior 6).
          items: { open: 3, done: 1 },
        },
        expect.objectContaining({ h: { $handle: 'project', id: testId(6) } }),
      ],
    });
  });

  test('one business, or the statuses asked for', async () => {
    const names = async (workspace_id: string | null, statuses: ProjectStatus[] | null) =>
      ((await list(workspace_id, statuses)) as { projects: { name: string }[] }).projects.map(
        ({ name }) => name,
      );
    expect(await names(shop, null)).toEqual(['مشروع 6']);
    expect(await names(office, ['done', 'archived'])).toEqual(['مشروع 3', 'مشروع 4']);
  });
});

describe('[T4.2-11] projects.create', () => {
  const create = { name: 'افتتاح فرع التجمع', description: null, target_date: '2027-03-01' };

  test('goes to the end of the business’s list; null is the conversation’s business', async () => {
    const tables = { projects: [project(1, { sort_key: 'a0' }), project(2, { sort_key: 'a5' })] };
    const calls = await commandCallsOf(
      createProjectTool,
      { ...create, workspace_id: null },
      contextOf(tables, office),
    );
    expect(calls).toHaveLength(1);
    const [only] = calls;
    expect(only?.command).toBe(createProject);
    expect(only?.args).toMatchObject({ workspace_id: office, ...create });
    const key = (only?.args as { sort_key: string }).sort_key;
    expect(key > 'a5').toBe(true);
    expect(createProject.args.safeParse(only?.args).success).toBe(true);
  });

  test('a list whose keys grew too long gets new keys first, in the same call', async () => {
    const tables = {
      projects: [project(1, { sort_key: 'a0' }), project(2, { sort_key: 'z'.repeat(41) })],
    };
    const calls = await commandCallsOf(
      createProjectTool,
      { ...create, workspace_id: office },
      contextOf(tables),
    );
    expect(calls.map(({ command }) => command)).toEqual([
      updateProject,
      updateProject,
      createProject,
    ]);
    const keys = calls
      .map(({ args }) => args as { sort_key?: string; patch?: { sort_key: string } })
      .map((args) => args.patch?.sort_key ?? args.sort_key ?? '');
    expect([...keys].sort()).toEqual(keys);
    for (const { command, args } of calls)
      expect((command.args as ZodType).safeParse(args).success).toBe(true);
  });

  test('a conversation over every business must name one', async () => {
    await expect(
      commandCallsOf(createProjectTool, { ...create, workspace_id: null }, contextOf({})),
    ).rejects.toThrow(CommandError);
  });

  test('the result is the new project’s handle', () => {
    const changes = [
      { entity_type: 'projects', entity_id: testId(1), before: {}, after: { sort_key: 'a1' } },
      { entity_type: 'projects', entity_id: testId(2), before: null, after: {} },
    ];
    expect(createProjectTool.project({ changes }, {} as never)).toEqual({
      created: { $handle: 'project', id: testId(2) },
    });
  });
});

describe('[T4.2-11] projects.update', () => {
  const none = { project_id: testId(1), name: null, description: null, target_date: null };
  const callsOf = (input: object) =>
    commandCallsOf(updateProjectTool, { ...none, status: null, ...input }, contextOf({}));

  test('patches only the fields given; "" clears the description and the day', async () => {
    expect(await callsOf({ name: 'الحملة', description: '', target_date: '' })).toEqual([
      {
        command: updateProject,
        args: {
          id: testId(1),
          patch: { name: 'الحملة', description: null, target_date: null },
        },
      },
    ]);
  });

  test('a status goes through project.setStatus, after the fields', async () => {
    expect(await callsOf({ status: 'archived' })).toEqual([
      { command: setProjectStatus, args: { id: testId(1), status: 'archived' } },
    ]);
    const calls = await callsOf({ name: 'الحملة', status: 'done' });
    expect(calls.map(({ command }) => command)).toEqual([updateProject, setProjectStatus]);
    for (const { command, args } of calls)
      expect((command.args as ZodType).safeParse(args).success).toBe(true);
  });
});

describe('[T4.2-11] projects.move', () => {
  const tables = {
    projects: [project(1), project(2, { deleted_at: NOW })],
    items: [
      item(11, { project_id: testId(1) }),
      item(12, { project_id: testId(1), status: 'done' }),
      item(13, { project_id: testId(1), deleted_at: NOW }),
    ],
  };

  test('one project.move, and a card with the count of the items the owner sees go (F4.2-AC3)', async () => {
    const input = { project_id: testId(1), workspace_id: shop };
    expect(await commandCallsOf(moveProjectTool, input, contextOf(tables))).toEqual([
      { command: moveProject, args: { id: testId(1), workspace_id: shop } },
    ]);
    expect(await moveProjectTool.card?.(contextOf(tables), input)).toEqual({
      kind: 'move_project',
      project_id: testId(1),
      name: 'مشروع 1',
      from_workspace_id: office,
      to_workspace_id: shop,
      items: 2,
    });
    expect(
      await moveProjectTool.card?.(contextOf(tables), { ...input, project_id: testId(2) }),
    ).toMatchObject({ items: 0 });
  });

  test('the result names the project and the business, with no count the changes could not tell', () => {
    const moved = (id: string) => ({
      entity_type: 'items',
      entity_id: id,
      before: { workspace_id: office },
      after: { workspace_id: shop },
    });
    expect(
      moveProjectTool.project(
        { changes: [moved(testId(11)), moved(testId(12))] },
        { project_id: testId(1), workspace_id: shop },
      ),
    ).toEqual({
      moved: { $handle: 'project', id: testId(1) },
      to: { $handle: 'workspace', id: shop },
    });
  });
});

describe('[T4.2-11] tags.apply and tags.remove', () => {
  const tables = {
    items: [item(11), item(12), item(13, { workspace_id: shop }), item(14, { deleted_at: NOW })],
    tags: [
      tag(21, 'موردين', office),
      tag(22, 'ضرايب', null),
      tag(23, 'موردين', shop, { deleted_at: NOW }),
      tag(24, 'عاجل', shop),
    ],
  };
  const apply = (item_ids: string[], name: string) =>
    commandCallsOf(applyTagTool, { item_ids, tag: name }, contextOf(tables));
  const remove = (item_ids: string[], name: string) =>
    commandCallsOf(removeTagTool, { item_ids, tag: name }, contextOf(tables));

  test('a tag of the item’s business comes first, as a typed hashtag; Arabic is compared folded', async () => {
    expect(await apply([testId(11), testId(12)], '#مورّدين')).toEqual([
      { command: applyTag, args: { item_id: testId(11), tag_id: testId(21) } },
      { command: applyTag, args: { item_id: testId(12), tag_id: testId(21) } },
    ]);
  });

  test('a tenant-wide tag serves every business', async () => {
    expect(await apply([testId(11), testId(13)], 'ضرايب')).toEqual([
      { command: applyTag, args: { item_id: testId(11), tag_id: testId(22) } },
      { command: applyTag, args: { item_id: testId(13), tag_id: testId(22) } },
    ]);
  });

  test('a missing tag is made in the item’s business first, in the same call', async () => {
    // «موردين» of the shop is deleted: the shop's item gets a new one; the office has its own.
    const calls = await apply([testId(13), testId(11)], 'موردين');
    expect(calls).toEqual([
      {
        command: createTag,
        args: { id: testId(501), workspace_id: shop, name: 'موردين' },
      },
      { command: applyTag, args: { item_id: testId(13), tag_id: testId(501) } },
      { command: applyTag, args: { item_id: testId(11), tag_id: testId(21) } },
    ]);
    for (const { command, args } of calls)
      expect((command.args as ZodType).safeParse(args).success).toBe(true);
    expect(
      applyTagTool.project(
        {
          changes: [
            { entity_type: 'tags', entity_id: testId(501), before: null, after: {} },
            { entity_type: 'item_tags', entity_id: testId(1), before: null, after: {} },
          ],
        },
        { item_ids: [testId(13), testId(11)], tag: '#موردين' },
      ),
    ).toEqual({
      tag: 'موردين',
      items: [
        { $handle: 'item', id: testId(13) },
        { $handle: 'item', id: testId(11) },
      ],
      tagged: 1,
      created: true,
    });
  });

  test('an item that is gone is not found', async () => {
    await expect(apply([testId(14)], 'ضرايب')).rejects.toThrow(CommandError);
    await expect(apply([testId(99)], 'ضرايب')).rejects.toThrow(CommandError);
  });

  test('remove takes off the tag of each item’s business, and skips an item whose business has none', async () => {
    expect(await remove([testId(11), testId(13)], 'موردين')).toEqual([
      { command: removeTag, args: { item_id: testId(11), tag_id: testId(21) } },
    ]);
    expect(await remove([testId(13)], '#عاجل')).toEqual([
      { command: removeTag, args: { item_id: testId(13), tag_id: testId(24) } },
    ]);
  });

  test('remove of a tag that no item’s business has is not found, and makes nothing', async () => {
    await expect(remove([testId(11)], 'مش موجود')).rejects.toMatchObject({
      code: 'E_NOT_FOUND',
      fields: ['tag'],
    });
    await expect(remove([testId(11)], 'عاجل')).rejects.toThrow(CommandError);
  });
});
