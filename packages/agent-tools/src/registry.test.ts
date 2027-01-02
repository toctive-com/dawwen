// SPDX-License-Identifier: AGPL-3.0-only
import { type AnyCommand, COMMANDS, completeTask, defineCommand, reopenTask } from '@dawwen/core';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { defineTool } from './define.js';
import { TOOLS, toolRegistry } from './registry.js';
import { defineToolSchema, TOOL_SCHEMAS } from './schema/index.js';

const schema = (name: string) =>
  defineToolSchema({
    name,
    description: 'A test tool. e.g. «جرّب»',
    input: z.strictObject({ id: z.string() }),
    tier: 'write',
    describe: () => name,
    scope: 'workspace',
  });

const wrapping = (name: string, command = completeTask) =>
  defineTool(schema(name), { command, args: ({ id }) => [{ id }], project: () => null });

const reading = (name: string) =>
  defineTool(defineToolSchema({ ...schema(name), tier: 'read' }), {
    query: () => Promise.resolve(null),
    project: () => null,
  });

describe('[F3.2] tool registry', () => {
  test('looks up tools by name', () => {
    const registry = toolRegistry([wrapping('items.complete'), reading('items.list')]);
    expect(registry.names).toEqual(['items.complete', 'items.list']);
    expect(registry.get('items.list')?.kind).toBe('query');
  });

  test('refuses two tools with one name, a write and a read alike', () => {
    expect(() => toolRegistry([wrapping('items.complete'), reading('items.complete')])).toThrow(
      'Tool items.complete is defined twice',
    );
  });

  test('refuses a tool over a command that is not in the command registry', () => {
    const copy = defineCommand({ ...completeTask, name: 'items.complete' });
    expect(() => toolRegistry([wrapping('items.complete', copy)])).toThrow(
      'Tool items.complete runs items.complete, which is not a registered command',
    );
    expect(COMMANDS).toContain(completeTask);
    expect(() => toolRegistry([wrapping('items.complete')], [])).toThrow(/not a registered/);
  });

  test('checks the commands of also like the command', () => {
    const copy = defineCommand({ ...reopenTask, name: 'items.reopen' });
    const both = (also: AnyCommand) =>
      defineTool(schema('items.complete'), {
        command: completeTask,
        also: [also],
        args: ({ id }) => [{ id }],
        project: () => null,
      });
    expect(toolRegistry([both(reopenTask)]).names).toEqual(['items.complete']);
    expect(() => toolRegistry([both(copy)])).toThrow(
      'Tool items.complete runs items.reopen, which is not a registered command',
    );
  });
});

describe('[F3.2-AC1] the product registry', () => {
  test('TOOLS and TOOL_SCHEMAS hold the same tools, in the same order', () => {
    expect(TOOLS.names).toEqual(TOOL_SCHEMAS.names);
  });

  test.each(TOOLS.all.map((tool) => [tool.name, tool] as const))(
    '%s has the schema the screens see: input, tier, risk, preview and scope',
    (name, tool) => {
      const client = TOOL_SCHEMAS.get(name);
      expect(client).toBeDefined();
      expect(tool.input).toBe(client?.input);
      expect(tool.tier).toBe(client?.tier);
      expect(tool.risk).toBe(client?.risk);
      expect(tool.describe).toBe(client?.describe);
      expect(tool.scope).toBe(client?.scope);
    },
  );

  test('every tool has a risk, a preview and a projection', () => {
    for (const tool of TOOLS.all) {
      expect(typeof tool.describe, tool.name).toBe('function');
      expect(typeof tool.project, tool.name).toBe('function');
    }
  });
});
