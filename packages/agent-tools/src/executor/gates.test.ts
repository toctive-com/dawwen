// SPDX-License-Identifier: AGPL-3.0-only
import { type AnyCommand, completeTask, defineCommand } from '@dawwen/core';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { defineTool } from '../define.js';
import { bulkAbove, catalogOf, defineToolSchema } from '../schema/index.js';
import {
  AGENT_WRITE_LIMITS,
  capReached,
  checkAllowed,
  checkTier,
  crossesWorkspaces,
  escalationsBefore,
  lockedFieldsWritten,
  mustHold,
  parseInput,
  toolOfWireName,
  type TurnPolicy,
  workspacesOf,
} from './gates.js';

const complete = defineTool(
  defineToolSchema({
    name: 'items.complete',
    description: 'Mark items done. e.g. «خلّص تاسك المورد»',
    input: z.strictObject({ item_ids: z.array(z.uuid()).min(1).max(200) }),
    tier: 'write',
    risk: ({ item_ids }) => bulkAbove(item_ids.length),
    describe: () => 'complete',
    scope: 'workspace',
  }),
  {
    command: completeTask,
    args: ({ item_ids }) => item_ids.map((id) => ({ id })),
    project: () => null,
  },
);

const send = defineTool(
  defineToolSchema({
    name: 'whatsapp.send',
    description: 'Send a WhatsApp message. e.g. «ابعت لحسن»',
    input: z.strictObject({ text: z.string() }),
    tier: 'external',
    describe: () => 'send',
    scope: 'tenant',
  }),
  { command: completeTask, args: () => [], project: () => null },
);

const stepUpCommand = defineCommand({
  name: 'test.guarded',
  v: 1,
  clientCallable: false,
  stepUp: 1,
  args: z.strictObject({}),
  touches: {},
  run: () => Promise.resolve(),
}) as AnyCommand;

const guarded = defineTool(
  defineToolSchema({
    name: 'test.guarded',
    description: 'A command that needs a step-up.',
    input: z.strictObject({}),
    tier: 'write',
    describe: () => 'guarded',
    scope: 'tenant',
  }),
  { command: stepUpCommand, args: () => [{}], project: () => null },
);

const tools = catalogOf([complete, send, guarded]);

const turn = (patch: Partial<TurnPolicy> = {}): TurnPolicy => ({
  channel: 'app',
  tainted: false,
  allowed: new Set(tools.names),
  externalRequested: false,
  workspaceId: 'w1',
  approval: null,
  ...patch,
});

describe('[F3.2] the tool of a wire name', () => {
  test('a wire name finds its tool', () => {
    expect(toolOfWireName(tools, 'items__complete')).toEqual({ ok: true, value: complete });
  });

  test.each(['items.complete', 'items__delete', 'tools__run', ''])(
    'a dotted or made-up name %j is an unknown tool with a hint',
    (name) => {
      const found = toolOfWireName(tools, name);
      expect(found).toMatchObject({ ok: false, error: { code: 'unknown_tool' } });
      expect(found.ok || found.error.hint).toMatch(/tools__more/);
    },
  );
});

describe('[F3.2] the allow-list of the step', () => {
  test('a tool outside the allow-list is refused, whatever the model was shown', () => {
    expect(checkAllowed(complete, turn())).toBeUndefined();
    expect(checkAllowed(complete, turn({ allowed: new Set(['items.list']) }))).toMatchObject({
      code: 'tool_not_allowed',
    });
  });

  test('a command that needs a step-up is never run by the agent, even when allowed', () => {
    expect(checkAllowed(guarded, turn())).toMatchObject({ code: 'tool_not_allowed' });
  });
});

describe('[F3.2] the arguments', () => {
  test('valid arguments are parsed', () => {
    const id = '01900000-0000-7000-8000-000000000001';
    expect(parseInput(complete, { item_ids: [id] })).toEqual({
      ok: true,
      value: { item_ids: [id] },
    });
  });

  test('invalid ones name the paths and the problem, never the values', () => {
    const parsed = parseInput(complete, {
      item_ids: ['كلّم منى'],
      extra: 'سر',
    });
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.error.code).toBe('invalid_args');
    expect(parsed.error.fields).toEqual([
      expect.stringMatching(/^item_ids\.0: /),
      'extra (unknown field)',
    ]);
    expect(JSON.stringify(parsed.error)).not.toMatch(/منى|سر/);
  });

  test('arguments that are not an object are refused as a whole', () => {
    expect(parseInput(complete, 'I12')).toMatchObject({
      ok: false,
      error: { code: 'invalid_args', fields: [expect.stringMatching(/^\(arguments\): /)] },
    });
  });
});

describe('[F3.2] channel and taint of the tier (02 §9.3.1)', () => {
  test('reads, writes and bulk pass on every channel', () => {
    for (const channel of ['app', 'voice', 'whatsapp', 'system'] as const) {
      for (const risk of ['read', 'write', 'bulk'] as const) {
        expect(checkTier(complete, risk, turn({ channel, tainted: true }))).toBeUndefined();
      }
    }
  });

  test('[F3.2-AC3e] a background run never sends, tainted or not, even when asked', () => {
    for (const tainted of [false, true]) {
      expect(
        checkTier(send, 'external', turn({ channel: 'system', tainted, externalRequested: true })),
      ).toMatchObject({ code: 'tool_not_allowed' });
    }
  });

  test('[F3.2-AC3] a tainted turn sends only what the owner’s own message asked for', () => {
    expect(checkTier(send, 'external', turn({ tainted: true }))).toMatchObject({
      code: 'tool_not_allowed',
    });
    expect(checkTier(send, 'external', turn({ tainted: true, externalRequested: true }))).toBe(
      undefined,
    );
    expect(checkTier(send, 'external', turn())).toBeUndefined();
  });
});

describe('[F3.2] escalations known before running', () => {
  test('an untainted write runs; bulk and external wait for the owner', () => {
    expect(escalationsBefore('read', turn())).toEqual([]);
    expect(escalationsBefore('write', turn())).toEqual([]);
    expect(escalationsBefore('bulk', turn())).toEqual(['bulk']);
    expect(escalationsBefore('external', turn())).toEqual(['external']);
  });

  test('[F3.2-AC3a] in a tainted turn a write waits too, and bulk says why', () => {
    expect(escalationsBefore('write', turn({ tainted: true }))).toEqual(['tainted']);
    expect(escalationsBefore('bulk', turn({ tainted: true }))).toEqual(['bulk', 'tainted']);
    expect(escalationsBefore('read', turn({ tainted: true }))).toEqual([]);
  });
});

describe('[F3.2] holding for the owner', () => {
  test('a call of the model is held for any reason or locked field', () => {
    expect(mustHold([], [], null)).toBe(false);
    expect(mustHold(['bulk'], [], null)).toBe(true);
    expect(mustHold([], ['i1:priority'], null)).toBe(true);
  });

  test('an approved call runs for what its preview showed, and is held again for anything more', () => {
    const approval = {
      escalations: ['bulk'] as const,
      lockedFields: ['i1:priority'],
      snapshot: { entityRefs: [], fingerprint: 'f' },
    };
    expect(mustHold(['bulk'], ['i1:priority'], approval)).toBe(false);
    expect(mustHold([], [], approval)).toBe(false);
    expect(mustHold(['bulk', 'cross_workspace'], [], approval)).toBe(true);
    expect(mustHold(['bulk', 'locked_field'], ['i1:priority', 'i2:title'], approval)).toBe(true);
  });
});

describe('[F3.2] workspaces of the changes (Behavior 4)', () => {
  const change = (before: Record<string, string> | null) => ({
    entity_type: 'items',
    entity_id: 'i1',
    before,
    after: {},
  });

  test('a move writes in the workspace it leaves and the one it enters', () => {
    expect(workspacesOf(change({ workspace_id: 'w1' }), { workspace_id: 'w2' }, undefined)).toEqual(
      ['w1', 'w2'],
    );
  });

  test('a link row writes in its item’s workspace', () => {
    expect(workspacesOf(change(null), { item_id: 'i1' }, { workspace_id: 'w3' })).toEqual(['w3']);
  });

  test('more than one workspace, or another than the conversation’s, crosses', () => {
    expect(crossesWorkspaces(new Set(['w1']), turn())).toBe(false);
    expect(crossesWorkspaces(new Set(), turn())).toBe(false);
    expect(crossesWorkspaces(new Set(['w2']), turn())).toBe(true);
    expect(crossesWorkspaces(new Set(['w1', 'w2']), turn())).toBe(true);
    expect(crossesWorkspaces(new Set(['w2']), turn({ workspaceId: null }))).toBe(false);
    expect(crossesWorkspaces(new Set(['w1', 'w2']), turn({ workspaceId: null }))).toBe(true);
  });
});

describe('[F3.2] owner-locked fields (02 §3.4 rule 6)', () => {
  const update = {
    entity_type: 'items',
    entity_id: 'i1',
    before: { priority: 2, title: 'a' },
    after: { priority: 1, title: 'b' },
  };
  const lock = (field: string, unlocked_at: string | null, id = `l-${field}`) => ({
    id,
    item_id: 'i1',
    field,
    unlocked_at,
  });

  test('a change of a locked field is found; an unlocked or other field is not', () => {
    expect(
      lockedFieldsWritten([update], new Map(), [
        lock('priority', null),
        lock('title', '2027-01-01T00:00:00.000Z'),
        lock('due_at', null),
      ]),
    ).toEqual(['i1:priority']);
  });

  test('a lock the call itself makes or reopens counts as it was before the call', () => {
    const made = {
      entity_type: 'item_field_locks',
      entity_id: 'l-priority',
      before: null,
      after: {},
    };
    expect(lockedFieldsWritten([update, made], new Map(), [lock('priority', null)])).toEqual([]);
    const reopened = {
      entity_type: 'item_field_locks',
      entity_id: 'l-title',
      before: { unlocked_at: '2027-01-01T00:00:00.000Z' },
      after: { unlocked_at: null },
    };
    expect(lockedFieldsWritten([update, reopened], new Map(), [lock('title', null)])).toEqual([]);
  });

  test('tags and people of an item are locked as a whole', () => {
    const tagged = {
      entity_type: 'item_tags',
      entity_id: 't1',
      before: null,
      after: { item_id: 'i1', tag_id: 'x' },
    };
    expect(lockedFieldsWritten([tagged], new Map(), [lock('tags', null)])).toEqual(['i1:tags']);
  });
});

describe('[F3.2] write caps (E3 F3.1 Behavior 2)', () => {
  test('50 writes in a turn, or 200 in a day, stop the next one', () => {
    expect(AGENT_WRITE_LIMITS).toEqual({ perTurn: 50, perDay: 200 });
    expect(capReached({ turn: 49, recent: 199 }, AGENT_WRITE_LIMITS)).toBeUndefined();
    const perTurn = capReached({ turn: 50, recent: 50 }, AGENT_WRITE_LIMITS);
    expect(perTurn?.code).toBe('write_cap_reached');
    expect(perTurn?.message).toMatch(/50 changes in this turn/);
    expect(capReached({ turn: 1, recent: 200 }, AGENT_WRITE_LIMITS)?.message).toMatch(
      /200 changes in a day/,
    );
  });
});
