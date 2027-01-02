// SPDX-License-Identifier: AGPL-3.0-only
// Where `proposed` goes for each answer of the executor, and what the row keeps (E3 F3.4 Behavior 2, T3.4-02).
import { confirmationExpiresAt, transitionToolCall } from '@dawwen/core';
import { describe, expect, test } from 'vitest';
import type { ToolCallRequest, TurnContext } from '../executor/execute.js';
import type { ToolCallOutcome } from '../executor/outcome.js';
import { toolCallRowOf } from './record.js';

const now = new Date('2027-01-02T09:00:00.000Z');
const request: ToolCallRequest = {
  name: 'items__complete',
  args: { item_ids: ['i1'] },
  conversationId: 'conversation',
  messageId: 'message',
  index: 2,
};
const turn: TurnContext = {
  session: { tenantId: 'tenant', userId: 'user' },
  turnId: 'turn',
  channel: 'app',
  tainted: true,
  allowed: new Set(),
  externalRequested: false,
  workspaceId: null,
  approval: null,
};
const identity = { toolName: 'items.complete', idempotencyKey: 'key', toolCallId: 'call' };

describe('[F3.4] the row of a call as the executor answered it', () => {
  test('a held call waits with its card, its reasons, its rows and a 24 h window', () => {
    const outcome: ToolCallOutcome = {
      ...identity,
      status: 'awaiting_confirmation',
      risk: 'bulk',
      escalations: ['bulk', 'locked_field'],
      input: { item_ids: ['i1'] },
      lockedFields: ['i1:priority'],
      preview: { ar: 'خلّص', en: 'Complete' },
      snapshot: { entityRefs: ['items:i1'], fingerprint: 'f' },
      stale: false,
    };
    const row = toolCallRowOf(request, turn, outcome, now);
    expect(row).toMatchObject({
      id: 'call',
      tenant_id: 'tenant',
      user_id: 'user',
      conversation_id: 'conversation',
      turn_id: 'turn',
      message_id: 'message',
      call_index: 2,
      tool_name: 'items.complete',
      idempotency_key: 'key',
      tainted: true,
      status: 'awaiting_confirmation',
      risk: 'bulk',
      escalations: ['bulk', 'locked_field'],
      locked_fields: ['i1:priority'],
      preview: { ar: 'خلّص', en: 'Complete' },
      entity_refs: ['items:i1'],
      preview_fingerprint: 'f',
      expires_at: confirmationExpiresAt(now),
    });
    expect(transitionToolCall('proposed', 'hold')).toEqual({ ok: true, to: row.status });
  });

  test('an executed call keeps what the model read and its action group', () => {
    const outcome: ToolCallOutcome = {
      ...identity,
      status: 'executed',
      risk: 'write',
      input: { item_ids: ['i1'] },
      result: { completed: 1 },
      actionGroupId: 'group',
      replayed: false,
    };
    expect(toolCallRowOf(request, turn, outcome, now)).toMatchObject({
      status: 'executed',
      action_group_id: 'group',
      result: { ok: true, result: { completed: 1 } },
    });
  });

  test('a call refused before its tool was known fails with the name and arguments the model sent', () => {
    const outcome: ToolCallOutcome = {
      ...identity,
      toolName: null,
      status: 'rejected',
      error: { code: 'unknown_tool', message: 'There is no tool items__complete.' },
    };
    const row = toolCallRowOf(request, turn, outcome, now);
    expect(row).toMatchObject({
      status: 'failed',
      risk: null,
      tool_name: 'items__complete',
      args: { item_ids: ['i1'] },
      result: { ok: false, error: { code: 'unknown_tool' } },
    });
    expect(row.expires_at).toBeUndefined();
  });
});
