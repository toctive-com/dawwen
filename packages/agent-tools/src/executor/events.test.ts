// SPDX-License-Identifier: AGPL-3.0-only
import { testId } from '@dawwen/testing';
import { expect, test } from 'vitest';
import { toolEventsOf } from './events.js';
import type { ExecutedToolCall } from './execute.js';

const toolCallId = testId(1);

test('[F3.2 Behavior 3a] a refused call streams what the model sent, with no ids and no risk', () => {
  const outcome: ExecutedToolCall = {
    toolName: 'people.get',
    idempotencyKey: 'k',
    toolCallId,
    status: 'rejected',
    error: { code: 'unknown_handle', message: 'm', hint: 'h', fields: ['person_id'] },
    handles: { args: [], result: [], rejection: 'hallucinated_ref', idBearing: true },
  };
  expect(toolEventsOf({ args: { person_id: 'P9' } }, outcome)).toEqual({
    call: {
      type: 'tool.call',
      tool_call_id: toolCallId,
      name: 'people.get',
      risk: null,
      args: { person_id: 'P9' },
      ui: { args: null, entities: [] },
    },
    result: {
      type: 'tool.result',
      tool_call_id: toolCallId,
      name: 'people.get',
      status: 'rejected',
      result: {
        ok: false,
        error: { code: 'unknown_handle', message: 'm', hint: 'h', fields: ['person_id'] },
      },
      ui: { entities: [] },
    },
  });
});
