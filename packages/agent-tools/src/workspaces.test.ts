// SPDX-License-Identifier: AGPL-3.0-only
import {
  clientActionSchema,
  type Row,
  unarchiveWorkspace,
  type Where,
  workspaceSwitchUiSchema,
} from '@dawwen/core';
import { testId } from '@dawwen/testing';
import { describe, expect, test } from 'vitest';
import type { CallContext, QueryContext } from './define.js';
import { TOOLS } from './registry.js';
import { type PreviewContext, TOOL_SCHEMAS } from './schema/index.js';
import {
  listWorkspacesTool,
  matchWorkspace,
  readWorkspaces,
  SWITCH_CHOICES_MAX,
  SWITCH_GUESS_MIN_LETTERS,
  type SwitchResult,
  switchWorkspaceTool,
  unarchiveWorkspaceTool,
  WORKSPACE_TOOLS,
} from './workspaces.js';

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const NOW = '2027-01-02T09:00:00.000Z';
const [personal, restaurant, branch, factory, agency, gone, cafeNour, cafeZamalek] = [
  testId(1001),
  testId(1002),
  testId(1003),
  testId(1004),
  testId(1005),
  testId(1006),
  testId(1007),
  testId(1008),
];

const workspace = (id: string, name: string, sort_key: string, patch: Row = {}): Row => ({
  id,
  name,
  name_alt: null,
  kind: 'business',
  color: 'blue',
  icon: 'store',
  sort_key,
  archived_at: null,
  deleted_at: null,
  ...patch,
});

const alias = (n: number, entityId: string, text: string, patch: Row = {}): Row => ({
  id: testId(n),
  entity_type: 'workspace',
  entity_id: entityId,
  alias: text,
  source: 'user',
  provenance: 'owner',
  confirmed_at: null,
  expires_at: null,
  ...patch,
});

const tables: Record<string, Row[]> = {
  workspaces: [
    // Given out of order: the tools read them by `sort_key`.
    workspace(factory, 'المصنع', 'a3'),
    workspace(personal, 'شخصي', 'a0', { kind: 'personal', name_alt: 'Personal' }),
    workspace(restaurant, 'المطعم', 'a1', { name_alt: 'Zayed Kitchen', color: 'orange' }),
    workspace(branch, 'مطعم التجمع', 'a2'),
    workspace(agency, 'الوكالة', 'a4', { name_alt: 'The agency', archived_at: NOW }),
    workspace(gone, 'المكتب', 'a5', { deleted_at: NOW }),
    workspace(cafeNour, 'كافيه النور', 'a6'),
    // A colour and an icon this version does not know: the chip gets null, and the screen its default look.
    workspace(cafeZamalek, 'كافيه الزمالك', 'a7', { color: 'ultraviolet', icon: null }),
  ],
  entity_aliases: [
    alias(1102, restaurant, 'زايد'),
    // The name itself is an alias row too: not repeated as another name.
    alias(1103, restaurant, 'المطعم'),
    // Learned from someone else's message and not confirmed: no name to switch by yet (F2.6 Behavior 5).
    alias(1104, factory, 'الورشة', { source: 'pipeline', provenance: 'external' }),
    // The old name of a rename, past its 90 days.
    alias(1105, factory, 'المخزن', { expires_at: '2026-12-01T00:00:00.000Z' }),
    // The old name of a rename, still in its days.
    alias(1106, factory, 'مصنع العاشر', { expires_at: '2027-03-01T00:00:00.000Z' }),
  ],
};

/** A read context over rows held in memory, as the Repo would give them. */
function contextOf(rows: Record<string, Row[]>, workspaceId: string | null = null): QueryContext {
  const matches = (row: Row, where: Where) =>
    Object.entries(where).every(([key, value]) => (row[key] ?? null) === value);
  return {
    workspaceId,
    session: { tenantId: testId(1), userId: testId(2) },
    now: NOW,
    get: (table, id) => Promise.resolve((rows[table] ?? []).find((row) => row['id'] === id)),
    find: (table, where) =>
      Promise.resolve((rows[table] ?? []).filter((row) => matches(row, where))),
  };
}

const t = (locale: 'ar' | 'en'): PreviewContext => ({
  locale,
  t: (key, values) => `${key}${values ? JSON.stringify(values) : ''}`,
});

const switchInput = (patch: { name?: string; workspace_id?: string; portfolio?: boolean }) =>
  switchWorkspaceTool.input.parse({
    name: patch.name ?? null,
    workspace_id: patch.workspace_id ?? null,
    portfolio: patch.portfolio ?? false,
  });

/** Runs the switch over the rows: what it found, what the model reads, the directive and the chips. */
async function switchTo(
  patch: Parameters<typeof switchInput>[0],
  rows: Record<string, Row[]> = tables,
) {
  // The executor resolves handles before the tool runs, so the tool gets the id in `workspace_id`.
  const { workspace_id: id, ...named } = patch;
  const input =
    id === undefined
      ? switchInput(named)
      : { ...switchInput({ workspace_id: 'W1' }), workspace_id: id };
  const result: SwitchResult = await switchWorkspaceTool.query(contextOf(rows), input);
  return {
    result,
    model: switchWorkspaceTool.project(result, input),
    clientAction: switchWorkspaceTool.clientAction?.(result, input) ?? null,
    ui: checkedUi(switchWorkspaceTool.ui?.(result, input) ?? null),
  };
}

/** Every ui payload is the shape the chips read. */
const checkedUi = (ui: unknown) => (ui === null ? null : workspaceSwitchUiSchema.parse(ui));

const ref = (id: string) => ({ $handle: 'workspace', id });
const hintOf = (model: unknown) => (model as { hint?: string }).hint ?? '';

describe('[T4.1-09] the workspace tools in the catalog', () => {
  test('are registered with the risk of the canonical table; unarchive runs the command of the screens', () => {
    expect(WORKSPACE_TOOLS.map(({ name, tier, kind }) => [name, tier, kind])).toEqual([
      ['workspaces.list', 'read', 'query'],
      ['workspaces.switch', 'read', 'query'],
      ['workspaces.unarchive', 'write', 'command'],
    ]);
    for (const tool of WORKSPACE_TOOLS) {
      expect(TOOLS.get(tool.name)).toBe(tool);
      expect(TOOL_SCHEMAS.has(tool.name)).toBe(true);
      expect(tool.scope).toBe('tenant');
    }
    expect(unarchiveWorkspaceTool.command).toBe(unarchiveWorkspace);
    // Of every tool (people, projects, tags, items…) only these two run in a deleted conversation workspace.
    expect(
      TOOLS.all
        .filter((tool) => tool.kind === 'query' && tool.runsWithoutWorkspace === true)
        .map(({ name }) => name),
    ).toEqual(['workspaces.list', 'workspaces.switch']);
    // No other tool gives the device a directive or chips yet.
    expect(
      TOOLS.all
        .filter((tool) => tool.kind === 'query' && (tool.clientAction ?? tool.ui) !== undefined)
        .map(({ name }) => name),
    ).toEqual(['workspaces.switch']);
    // The switch never escalates: it changes what the device shows, no data (F3.2 row, F4.1 eval "no data writes").
    expect(switchWorkspaceTool.risk).toBeUndefined();
  });

  test('the switch takes exactly one of a name, a handle or the portfolio', () => {
    const parse = (args: unknown) => switchWorkspaceTool.input.safeParse(args).success;
    expect(parse({ name: 'المطعم', workspace_id: null, portfolio: false })).toBe(true);
    expect(parse({ name: null, workspace_id: 'W1', portfolio: false })).toBe(true);
    expect(parse({ name: null, workspace_id: null, portfolio: true })).toBe(true);
    expect(parse({ name: null, workspace_id: null, portfolio: false })).toBe(false);
    expect(parse({ name: 'المطعم', workspace_id: 'W1', portfolio: false })).toBe(false);
    expect(parse({ name: 'المطعم', workspace_id: null, portfolio: true })).toBe(false);
    expect(parse({ name: '  ', workspace_id: null, portfolio: false })).toBe(false);
    // A raw id is no handle (F3.2 Behavior 3a).
    expect(parse({ name: null, workspace_id: restaurant, portfolio: false })).toBe(false);
    expect(parse({ name: 'المطعم', workspace_id: null, portfolio: false, extra: 1 })).toBe(false);
  });

  test('ar/en previews name the target', () => {
    expect(switchWorkspaceTool.describe(switchInput({ name: 'المطعم' }), t('ar'))).toBe(
      'tools.workspaces.switch{"target":"named","name":"المطعم"}',
    );
    expect(switchWorkspaceTool.describe(switchInput({ portfolio: true }), t('en'))).toBe(
      'tools.workspaces.switch{"target":"portfolio","name":""}',
    );
    expect(switchWorkspaceTool.describe(switchInput({ workspace_id: 'W2' }), t('en'))).toBe(
      'tools.workspaces.switch{"target":"chosen","name":""}',
    );
    expect(listWorkspacesTool.describe({ include_archived: false }, t('ar'))).toBe(
      'tools.workspaces.list',
    );
    expect(unarchiveWorkspaceTool.describe({ workspace_id: 'W1' }, t('ar'))).toBe(
      'tools.workspaces.unarchive',
    );
  });
});

describe('[T4.1-09] workspaces.list', () => {
  test('lists the live businesses in the owner’s order, archived ones only when asked', async () => {
    const live = await listWorkspacesTool.query(contextOf(tables), { include_archived: false });
    expect(live.workspaces.map(({ name }) => name)).toEqual([
      'شخصي',
      'المطعم',
      'مطعم التجمع',
      'المصنع',
      'كافيه النور',
      'كافيه الزمالك',
    ]);
    const all = await listWorkspacesTool.query(contextOf(tables), { include_archived: true });
    expect(all.workspaces.map(({ name }) => name)).toContain('الوكالة');
    expect(all.workspaces.map(({ name }) => name)).not.toContain('المكتب');
  });

  test('other names are the trusted aliases still in their days, not the name again', async () => {
    const found = await readWorkspaces(contextOf(tables));
    const byId = new Map(found.map((workspace) => [workspace.id, workspace]));
    expect(byId.get(restaurant)?.otherNames).toEqual(['زايد']);
    expect(byId.get(factory)?.otherNames).toEqual(['مصنع العاشر']);
  });

  test('the projection names businesses and the active one by refs, with no id', async () => {
    const input = { include_archived: true };
    const result = await listWorkspacesTool.query(contextOf(tables, restaurant), input);
    const model = listWorkspacesTool.project(result, input);
    const { active, workspaces } = model as { active: unknown; workspaces: { h: unknown }[] };
    expect(active).toEqual(ref(restaurant));
    const shown = (id: string) => workspaces.find(({ h }) => JSON.stringify(h).includes(id));
    expect(shown(restaurant)).toEqual({
      h: ref(restaurant),
      name: 'المطعم',
      name_alt: 'Zayed Kitchen',
      kind: 'business',
      other_names: ['زايد'],
      archived: false,
    });
    expect(shown(agency)).toMatchObject({ h: ref(agency), archived: true });
    // Ids appear only inside refs, which the executor turns into handles.
    const withoutRefs = JSON.stringify(model).replaceAll(/"id":"[^"]+"/g, '');
    expect(withoutRefs).not.toMatch(UUID);
    // In the portfolio there is no active business; archived is said only when asked.
    const portfolio = listWorkspacesTool.project(
      await listWorkspacesTool.query(contextOf(tables), { include_archived: false }),
      { include_archived: false },
    );
    expect(portfolio).toMatchObject({ active: null });
    expect(JSON.stringify(portfolio)).not.toContain('archived');
  });
});

describe('[T4.1-09] workspaces.switch', () => {
  test.each([
    ['the name', 'المطعم'],
    ['the name without its article', 'مطعم'],
    ['the other spelling', 'zayed kitchen'],
    ['an alias the owner gave', 'زايد'],
    ['Franco with a spoken article and no alias', 'el mat3am'],
    ['Franco without the article', 'mat3am'],
  ])('switches by %s, with the set_scope directive', async (_case, name) => {
    const { result, model, clientAction, ui } = await switchTo({ name });
    expect(result).toMatchObject({ kind: 'found', workspace: { id: restaurant } });
    expect(clientAction).toEqual({
      type: 'set_scope',
      scope: { kind: 'workspace', id: restaurant },
    });
    expect(clientActionSchema.parse(clientAction)).toEqual(clientAction);
    expect(model).toEqual({
      status: 'switched',
      scope: { workspace: ref(restaurant), name: 'المطعم' },
      client_action: { type: 'set_scope', scope: { kind: 'workspace', id: ref(restaurant) } },
    });
    expect(ui).toEqual({
      kind: 'switched',
      workspace: {
        workspace_id: restaurant,
        name: 'المطعم',
        name_alt: 'Zayed Kitchen',
        kind: 'business',
        color: 'orange',
        icon: 'store',
        archived: false,
      },
    });
  });

  test('an exact name wins over a business that starts with it (F4.1 "Edge cases")', async () => {
    expect((await switchTo({ name: 'المطعم' })).result).toMatchObject({
      kind: 'found',
      workspace: { name: 'المطعم' },
    });
    expect((await switchTo({ name: 'مطعم التجمع' })).result).toMatchObject({
      kind: 'found',
      workspace: { id: branch },
    });
  });

  test('switches to the Personal workspace and to the portfolio', async () => {
    expect((await switchTo({ name: 'الشخصي' })).clientAction).toEqual({
      type: 'set_scope',
      scope: { kind: 'workspace', id: personal },
    });
    const portfolio = await switchTo({ portfolio: true });
    expect(portfolio.clientAction).toEqual({ type: 'set_scope', scope: { kind: 'portfolio' } });
    expect(portfolio.model).toEqual({
      status: 'switched',
      scope: 'portfolio',
      client_action: { type: 'set_scope', scope: { kind: 'portfolio' } },
    });
    expect(portfolio.ui).toBeNull();
  });

  test('names that fit several businesses as well are choices, with chips, and switch nothing', async () => {
    const { result, model, clientAction, ui } = await switchTo({ name: 'كافيه' });
    expect(result).toMatchObject({ kind: 'ambiguous' });
    expect(clientAction).toBeNull();
    expect(model).toMatchObject({
      status: 'ambiguous',
      choices: [
        { h: ref(cafeNour), name: 'كافيه النور', name_alt: null },
        { h: ref(cafeZamalek), name: 'كافيه الزمالك', name_alt: null },
      ].sort((a, b) => a.name.length - b.name.length),
    });
    expect(hintOf(model)).toContain('workspaces.switch with the handle');
    const chips = ui as {
      kind: string;
      choices: { workspace_id: string; archived: boolean; color: unknown; icon: unknown }[];
    };
    expect(chips.kind).toBe('choices');
    expect(chips.choices.find(({ workspace_id }) => workspace_id === cafeZamalek)).toMatchObject({
      color: null,
      icon: null,
    });
    expect(
      chips.choices.map(({ workspace_id, archived }) => [workspace_id, archived]).sort(),
    ).toEqual(
      [
        [cafeNour, false],
        [cafeZamalek, false],
      ].sort(),
    );
  });

  test.each(['ال', 'الـ', 'el', 'the'])('an article alone (%s) names no business', async (name) => {
    const { result, clientAction, ui } = await switchTo({ name });
    expect(result).toEqual({ kind: 'none' });
    expect(clientAction).toBeNull();
    expect(ui).toBeNull();
  });

  test('a letter or two that fits several businesses is choices, never a switch', async () => {
    const { result, clientAction } = await switchTo({ name: 'م' });
    expect(result.kind).toBe('ambiguous');
    expect(clientAction).toBeNull();
  });

  test.each([
    ['شخ', personal],
    ['الزم', cafeZamalek],
  ])(
    'a short name (%s) that fits one business only is asked about, not switched',
    async (name, id) => {
      const { result, model, clientAction, ui } = await switchTo({ name });
      expect(result).toMatchObject({ kind: 'ambiguous', choices: [{ id }] });
      expect(model).toMatchObject({ status: 'ambiguous', choices: [{ h: ref(id) }] });
      expect(clientAction).toBeNull();
      expect(ui).toMatchObject({ kind: 'choices' });
    },
  );

  test('from three letters a business that starts with the name is switched to', async () => {
    expect((await switchTo({ name: 'شخص' })).result).toMatchObject({
      kind: 'found',
      workspace: { id: personal },
    });
    expect(SWITCH_GUESS_MIN_LETTERS).toBe(3);
  });

  test('the choices are at most five', () => {
    const many = Array.from({ length: 8 }, (_, n) => ({
      id: testId(1200 + n),
      name: `كافيه ${String(n)}`,
      nameAlt: null,
      kind: 'business' as const,
      color: null,
      icon: null,
      archived: false,
      otherNames: [],
    }));
    const match = matchWorkspace(many, 'كافيه');
    expect(match.kind === 'ambiguous' && match.choices.length).toBe(SWITCH_CHOICES_MAX);
  });

  test('an archived business is an offer to unarchive it, not a switch', async () => {
    for (const name of ['الوكالة', 'the agency']) {
      const { result, model, clientAction, ui } = await switchTo({ name });
      expect(result).toMatchObject({ kind: 'archived', workspace: { id: agency } });
      expect(clientAction).toBeNull();
      expect(model).toMatchObject({
        status: 'archived',
        workspace: { h: ref(agency), name: 'الوكالة', name_alt: 'The agency', archived: true },
        offer: 'unarchive',
      });
      expect(hintOf(model)).toContain('workspaces.unarchive');
      expect(ui).toMatchObject({
        kind: 'unarchive_offer',
        workspace: { workspace_id: agency, archived: true },
      });
    }
  });

  test('a chosen handle switches; an archived one is the offer; a gone one is not found', async () => {
    expect((await switchTo({ workspace_id: branch })).clientAction).toEqual({
      type: 'set_scope',
      scope: { kind: 'workspace', id: branch },
    });
    expect((await switchTo({ workspace_id: agency })).result.kind).toBe('archived');
    const deleted = await switchTo({ workspace_id: gone });
    expect(deleted.model).toMatchObject({ status: 'not_found' });
    expect(deleted.clientAction).toBeNull();
    expect((await switchTo({ workspace_id: testId(1999) })).result.kind).toBe('gone');
  });

  test('an unknown name, an untrusted alias, an expired alias or a deleted business are not found', async () => {
    for (const name of ['مدرسة', 'الورشة', 'المخزن', 'المكتب']) {
      const { model, clientAction, ui } = await switchTo({ name });
      expect(model, name).toMatchObject({ status: 'not_found' });
      expect(hintOf(model)).toContain('workspaces.list');
      expect(clientAction).toBeNull();
      expect(ui).toBeNull();
    }
    // The old name of a rename in its 90 days still routes (F4.1 "Edge cases").
    expect((await switchTo({ name: 'مصنع العاشر' })).result).toMatchObject({ kind: 'found' });
  });

  test('a tenant with no businesses finds nothing', async () => {
    expect((await switchTo({ name: 'المطعم' }, { workspaces: [] })).result).toEqual({
      kind: 'none',
    });
  });
});

describe('[T4.1-09] workspaces.unarchive', () => {
  const call: CallContext = { ...contextOf(tables), newId: () => testId(500) };

  test('runs workspace.unarchive on the business and names it by ref', async () => {
    expect(await unarchiveWorkspaceTool.args({ workspace_id: agency }, call)).toEqual([
      { id: agency },
    ]);
    expect(unarchiveWorkspaceTool.project({ changes: [] }, { workspace_id: agency })).toEqual({
      unarchived: ref(agency),
    });
  });
});
