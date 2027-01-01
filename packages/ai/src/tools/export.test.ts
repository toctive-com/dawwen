// SPDX-License-Identifier: AGPL-3.0-only
import { TOOLS } from '@dawwen/agent-tools';
import { handleOf, TOOL_SCHEMAS } from '@dawwen/agent-tools/schema';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import {
  checkIdArguments,
  exportTool,
  exportTools,
  fromWireName,
  lintDescription,
  toolOfWireName,
  toWireName,
} from './export.js';

const complete = {
  name: 'items.complete',
  description: 'Mark items as done. e.g. «خلّص تاسك المورد»',
  input: z.strictObject({ item_ids: z.array(handleOf('item')).min(1).max(200) }),
};
const move = {
  name: 'items.move',
  description: 'Move an item to another workspace or project. e.g. «انقل تاسك المورد للمطعم»',
  input: z.strictObject({
    item_id: handleOf('item'),
    workspace_id: handleOf('workspace'),
    project_id: handleOf('project').nullable(),
  }),
};
const search = {
  name: 'search',
  description: 'Search notes, items and transcripts by meaning. e.g. «فين كلام حسن عن الأسعار؟»',
  input: z.strictObject({ query: z.string(), limit: z.int().min(1).max(20) }),
};

describe('[F3.2] JSON Schema export of every tool (T3.2-02)', () => {
  test('every registered tool exports and lints', () => {
    const exported = exportTools(TOOL_SCHEMAS.all);
    expect(exported.map(({ name }) => name)).toEqual([...TOOL_SCHEMAS.names].sort());
    // The server registry holds the same tools, so nothing the executor runs is left out.
    expect(exportTools(TOOLS.all).map(({ name }) => name)).toEqual(
      exported.map(({ name }) => name),
    );
  });

  test('a tool becomes a strict schema: no other fields, every field required, nullable kept', () => {
    const tool = exportTool(move);
    expect(tool).toEqual({
      name: 'items.move',
      wire_name: 'items__move',
      description: move.description,
      parameters: {
        type: 'object',
        properties: {
          item_id: {
            type: 'string',
            pattern: '^I\\d{1,6}$',
            description: 'item handle from an earlier result, like I12',
          },
          workspace_id: {
            type: 'string',
            pattern: '^W\\d{1,6}$',
            description: 'workspace handle from an earlier result, like W12',
          },
          project_id: {
            anyOf: [
              {
                type: 'string',
                pattern: '^J\\d{1,6}$',
                description: 'project handle from an earlier result, like J12',
              },
              { type: 'null' },
            ],
          },
        },
        required: ['item_id', 'workspace_id', 'project_id'],
        additionalProperties: false,
      },
      unions: 1,
    });
    expect(Object.isFrozen(tool)).toBe(true);
  });

  test('limits become words, as for every strict schema', () => {
    const { parameters } = exportTool(complete);
    expect(parameters).toMatchObject({
      properties: { item_ids: { type: 'array', description: '(length at most 200)' } },
    });
    expect(exportTool(search).unions).toBe(0);
  });

  test('exports sorted by name', () => {
    expect(exportTools([search, move, complete]).map(({ wire_name }) => wire_name)).toEqual([
      'items__complete',
      'items__move',
      'search',
    ]);
  });

  test('an optional field is refused: strict tools use nullable, none or ""', () => {
    const optional = { ...search, input: z.strictObject({ query: z.string().optional() }) };
    expect(() => exportTool(optional)).toThrow(
      /Tool search: the input is not strict-compatible: .*nullable\(\) instead of optional\(\) for query/,
    );
  });

  test('refuses every problem of every tool at once, naming each tool', () => {
    const broken = [
      { ...complete, description: 'Mark items as done.' },
      {
        ...search,
        input: z.strictObject({ query: z.string(), tag: z.record(z.string(), z.string()) }),
      },
    ];
    expect(() => exportTools(broken)).toThrow(
      /Tool items\.complete: the description has no Arabic example[\s\S]*Tool search: the input/,
    );
  });

  test('two tools of one wire name are refused', () => {
    expect(() => exportTools([complete, { ...complete }])).toThrow(
      'Tools items.complete and items.complete share the wire name items__complete',
    );
  });
});

describe('[F3.2] wire names', () => {
  test.each([
    ['items.complete', 'items__complete'],
    ['items.bulk_update', 'items__bulk_update'],
    ['tools.run', 'tools__run'],
    ['search', 'search'],
  ])('%s ⇄ %s', (name, wireName) => {
    expect(toWireName(name)).toBe(wireName);
    expect(fromWireName(wireName)).toBe(name);
  });

  test('a called wire name finds its tool; a made-up or dotted one finds nothing', () => {
    const tools = [complete, search];
    expect(toolOfWireName(tools, 'items__complete')).toBe(complete);
    expect(toolOfWireName(tools, 'search')).toBe(search);
    expect(toolOfWireName(tools, 'items.complete')).toBeUndefined();
    expect(toolOfWireName(tools, 'items__delete')).toBeUndefined();
  });

  test('a name that is not a function name on the wire is refused', () => {
    expect(() => exportTool({ ...search, name: `a${'b'.repeat(64)}` })).toThrow(
      /is not a function name/,
    );
    expect(() => exportTool({ ...search, name: 'items.bulk__update' })).toThrow(
      /does not map back/,
    );
  });
});

describe('[F3.2] description lint (English + 1 Arabic example)', () => {
  test.each([
    complete.description,
    'List items with filters. e.g. «عندي إيه النهارده؟» or e.g. «وريني تاسكات حسن»',
  ])('accepts %j', (description) => {
    expect(lintDescription(description)).toEqual([]);
  });

  test.each([
    ['', 'has no Arabic example written as e.g. «…»'],
    ['Mark items as done.', 'has no Arabic example written as e.g. «…»'],
    ['Mark items as done. «خلّص تاسك المورد»', 'has no Arabic example written as e.g. «…»'],
    [
      'Mark items as done. e.g. «finish the supplier task»',
      'has no Arabic example written as e.g. «…»',
    ],
    [
      'خلّص التاسكات. e.g. «خلّص تاسك المورد»',
      'has Arabic outside «…»; the instructions are English',
    ],
    ['Done. e.g. «خلّص تاسك المورد»', 'has fewer than 3 English words'],
    [
      'Mark items as done, like 0192b0f4-6a4e-7c1d-9b0e-3f2a1c4d5e6f. e.g. «خلّص تاسك المورد»',
      'contains a UUID',
    ],
  ])('refuses %j: %s', (description, problem) => {
    expect(lintDescription(description)).toContain(problem);
  });
});

describe('[F3.2] handle-typed id arguments (Behavior 3a)', () => {
  test.each([
    ['a plain string id', z.strictObject({ item_id: z.string() }), 'item_id'],
    ['a UUID id', z.strictObject({ item_id: z.uuid() }), 'item_id'],
    ['a list of string ids', z.strictObject({ item_ids: z.array(z.string()) }), 'item_ids'],
    ['a nullable string id', z.strictObject({ project_id: z.string().nullable() }), 'project_id'],
    ['a bare id', z.strictObject({ id: z.string() }), 'id'],
    [
      'a nested id',
      z.strictObject({ patch: z.strictObject({ goal_id: z.string() }) }),
      'patch.goal_id',
    ],
  ])('refuses %s', (_, input, path) => {
    expect(() => exportTool({ ...search, input })).toThrow(
      `Tool search: ${path}: names an entity but is not a handle; use handleOf(kind)`,
    );
  });

  test('refuses a UUID anywhere, whatever its name', () => {
    const input = z.strictObject({ target: z.uuid() });
    expect(() => exportTool({ ...search, input })).toThrow(/target: is a UUID; use handleOf/);
  });

  test('accepts handles, lists and nullable handles, and leaves other names alone', () => {
    expect(checkIdArguments(exportTool(move).parameters)).toEqual([]);
    expect(checkIdArguments(exportTool(complete).parameters)).toEqual([]);
    const other = z.strictObject({ idea: z.string(), paid: z.boolean(), valid: z.string() });
    expect(() => exportTool({ ...search, input: other })).not.toThrow();
  });
});
