// SPDX-License-Identifier: AGPL-3.0-only
import { type AnyCommand, completeTask, defineCommand, reopenTask } from '@dawwen/core';
import { describe, expect, expectTypeOf, test } from 'vitest';
import { z } from 'zod';
import {
  type CallContext,
  callOf,
  type CommandCall,
  commandCallsOf,
  defineTool,
  isCommandCall,
} from './define.js';
import { bulkAbove, defineToolSchema } from './schema/index.js';

const completeSchema = defineToolSchema({
  name: 'items.complete',
  description: 'Mark items done. e.g. «خلّص تاسك المورد»',
  input: z.strictObject({ item_ids: z.array(z.string()).min(1).max(200) }),
  tier: 'write',
  risk: ({ item_ids }) => bulkAbove(item_ids.length),
  describe: ({ item_ids }, { t }) => t('tools.items.complete', { count: item_ids.length }),
  scope: 'workspace',
});

const listSchema = defineToolSchema({
  name: 'items.list',
  description: 'List items. e.g. «عندي إيه النهارده؟»',
  input: z.strictObject({ text: z.string() }),
  tier: 'read',
  describe: ({ text }, { t }) => t('tools.items.list', { text }),
  scope: 'workspace',
});

const complete = defineTool(completeSchema, {
  command: completeTask,
  args: ({ item_ids }) => item_ids.map((id) => ({ id })),
  project: ({ changes }) => ({ changed: changes.length }),
});

const list = defineTool(listSchema, {
  query: async ({ find }, { text }) => find('items', { title: text }),
  project: (rows) => ({ count: rows.length }),
});

const { risk: _risk, ...withoutRisk } = completeSchema;

const context: CallContext = {
  workspaceId: 'w1',
  session: { tenantId: 't1', userId: 'u1' },
  now: '2027-01-01T00:00:00.000Z',
  get: () => Promise.resolve(undefined),
  find: () => Promise.resolve([]),
  newId: () => 'n1',
};

describe('[F3.2] defineTool', () => {
  test('[F3.2-AC1] a write tool has its schema, command, args and projection', () => {
    expect(complete.kind).toBe('command');
    expect(complete.name).toBe('items.complete');
    expect(complete.input).toBe(completeSchema.input);
    expect(complete.describe).toBe(completeSchema.describe);
    expect(complete.risk).toBe(completeSchema.risk);
    expect(complete.command).toBe(completeTask);
    expect(Object.isFrozen(complete)).toBe(true);
  });

  test('a write tool turns one call into one command call per item, all valid command arguments', () => {
    const calls = complete.args({ item_ids: ['a', 'b'] }, context);
    expect(calls).toEqual([{ id: 'a' }, { id: 'b' }]);
    const change = { entity_type: 'items', entity_id: 'a', before: null, after: {} };
    expect(complete.project({ changes: [change, change] }, { item_ids: ['a', 'b'] })).toEqual({
      changed: 2,
    });
  });

  test('a read tool runs its query through the read context and projects the rows', async () => {
    const rows = await list.query(
      {
        ...context,
        find: (table, where) =>
          Promise.resolve([{ id: 'i1', table, title: String(where['title']) }]),
      },
      { text: 'x' },
    );
    expect(list.kind).toBe('query');
    expect(list.project(rows, { text: 'x' })).toEqual({ count: 1 });
  });

  test('a write tool must run a command, so its tier is never read', () => {
    expect(() =>
      defineTool(defineToolSchema({ ...withoutRisk, tier: 'read' }), {
        command: completeTask,
        args: () => [],
        project: () => null,
      }),
    ).toThrow(/runs items.complete, so its tier is not read/);
  });

  test('a query is a read and never escalates', () => {
    expect(() =>
      defineTool(defineToolSchema({ ...listSchema, tier: 'write' }), {
        query: () => Promise.resolve([]),
        project: () => null,
      }),
    ).toThrow(/a query is a read/);
    expect(() =>
      defineTool(defineToolSchema({ ...listSchema, risk: () => 'bulk' }), {
        query: () => Promise.resolve([]),
        project: () => null,
      }),
    ).toThrow(/a read does not escalate/);
  });

  test('a client directive, a ui payload and runsWithoutWorkspace are checked', () => {
    const query = () => Promise.resolve([]);
    const project = () => null;
    expect(() => defineTool(listSchema, { query, project, ui: 1 } as never)).toThrow(
      /ui is not a function/,
    );
    expect(() => defineTool(listSchema, { query, project, clientAction: 'x' } as never)).toThrow(
      /clientAction is not a function/,
    );
    expect(() =>
      defineTool(listSchema, { query, project, runsWithoutWorkspace: false } as never),
    ).toThrow(/runsWithoutWorkspace/);
    expect(defineTool(listSchema, { query, project, runsWithoutWorkspace: true })).toMatchObject({
      runsWithoutWorkspace: true,
    });
  });

  test('takes either a command or a query, never both or neither', () => {
    expect(() =>
      defineTool(completeSchema, {
        command: completeTask,
        query: () => Promise.resolve([]),
        args: () => [],
        project: () => null,
      } as never),
    ).toThrow(/either a command or a query/);
    expect(() => defineTool(completeSchema, { project: () => null } as never)).toThrow(
      /either a command or a query/,
    );
  });

  test('refuses a schema not made by defineToolSchema, whose checks would be skipped', () => {
    expect(() =>
      defineTool(
        { ...completeSchema },
        { command: completeTask, args: () => [], project: () => null },
      ),
    ).toThrow(/defineToolSchema/);
  });

  test('refuses a missing projection, args or a command that is not a core command', () => {
    expect(() =>
      defineTool(completeSchema, { command: completeTask, args: () => [] } as never),
    ).toThrow(/project is missing/);
    expect(() =>
      defineTool(completeSchema, { command: completeTask, project: () => null } as never),
    ).toThrow(/args is missing/);
    expect(() =>
      defineTool(completeSchema, {
        command: { name: 'items.complete' } as AnyCommand,
        args: () => [],
        project: () => null,
      }),
    ).toThrow(/not a core command/);
    expect(() =>
      defineTool(completeSchema, {
        command: completeTask,
        args: () => [],
        project: () => null,
        card: 'similar people' as never,
      }),
    ).toThrow(/card is not a function/);
    expect(() =>
      defineTool(completeSchema, {
        command: completeTask,
        also: [{ name: 'items.reopen' } as AnyCommand],
        args: () => [],
        project: () => null,
      }),
    ).toThrow(/not a core command/);
    expect(() =>
      defineTool(completeSchema, {
        command: completeTask,
        also: [completeTask],
        args: () => [],
        project: () => null,
      }),
    ).toThrow(/is the command, not one of also/);
  });

  test('a call runs the arguments of its command and, through callOf, the commands of also', async () => {
    const both = defineTool(completeSchema, {
      command: completeTask,
      also: [reopenTask],
      args: ({ item_ids }) =>
        Promise.resolve([{ id: item_ids[0] ?? '' }, callOf(reopenTask, { id: item_ids[1] ?? '' })]),
      project: () => null,
    });
    expect(await commandCallsOf(both, { item_ids: ['a', 'b'] }, context)).toEqual([
      { command: completeTask, args: { id: 'a' } },
      { command: reopenTask, args: { id: 'b' } },
    ]);
    // A plain object shaped like a call is still arguments of the command.
    expect(isCommandCall({ command: reopenTask, args: {} })).toBe(false);
    const stray = defineTool(completeSchema, {
      command: completeTask,
      args: () => [callOf(reopenTask, { id: 'a' })],
      project: () => null,
    });
    await expect(commandCallsOf(stray, { item_ids: ['a'] }, context)).rejects.toThrow(
      /items.reopen, which is not in also/,
    );
  });

  test('the args of a tool are typed by its command', () => {
    type Args = { id: string; subtasks?: boolean | undefined } | CommandCall;
    expectTypeOf(complete.args).returns.toEqualTypeOf<readonly Args[] | Promise<readonly Args[]>>();
  });

  test('a tool offers what the T4 check of the registry reads: its name and the command it runs', () => {
    // The shape of `ToolLike` in schema/forbidden.ts (T0.9-11), which T3.2-09 runs over `TOOLS`.
    type ToolLike = { name: string; command?: Pick<AnyCommand, 'name' | 'touches'> };
    expectTypeOf(complete).toExtend<ToolLike>();
    expectTypeOf(list).toExtend<ToolLike>();
    const secret = defineCommand({
      name: 'test.secret',
      v: 1,
      clientCallable: false,
      args: z.strictObject({}),
      touches: { tenant_secrets: ['value'] },
      run: async () => {},
    });
    const tool = defineTool(defineToolSchema({ ...completeSchema, name: 'test.secret' }), {
      command: secret,
      args: () => [],
      project: () => null,
    });
    expect(tool.command.touches).toEqual({ tenant_secrets: ['value'] });
  });
});
