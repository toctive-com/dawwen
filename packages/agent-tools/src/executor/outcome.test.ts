// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { modelResultOf, type ToolCallOutcome } from './outcome.js';

const identity = { toolName: 'items.complete', idempotencyKey: 'k', toolCallId: 'c' };

describe('[F3.2] the tool result the model reads', () => {
  test('an executed call gives its projection only: no ids of the history', () => {
    const outcome: ToolCallOutcome = {
      ...identity,
      status: 'executed',
      risk: 'write',
      input: {},
      result: { completed: 2 },
      actionGroupId: 'g',
      replayed: true,
      clientAction: null,
      ui: null,
    };
    expect(modelResultOf(outcome)).toEqual({ ok: true, result: { completed: 2 } });
  });

  test('a held call tells the model to stop and not call it again', () => {
    const outcome: ToolCallOutcome = {
      ...identity,
      status: 'awaiting_confirmation',
      risk: 'bulk',
      escalations: ['bulk'],
      input: {},
      lockedFields: [],
      preview: { ar: 'خلّص ٦ مهام', en: 'Complete 6 tasks' },
      card: { similar: ['someone'] },
    };
    const result = modelResultOf(outcome) as Record<string, unknown>;
    expect(result).toMatchObject({ ok: true, status: 'awaiting_confirmation' });
    expect(result['message']).toMatch(/confirm.*do not call it again/);
    // The card is the owner's.
    expect(JSON.stringify(result)).not.toContain('someone');
  });

  test('a refusal gives the code, the message, the hint and the fields', () => {
    const outcome: ToolCallOutcome = {
      ...identity,
      status: 'failed',
      error: { code: 'not_found', message: 'm', hint: 'h', fields: ['items'] },
    };
    expect(modelResultOf(outcome)).toEqual({
      ok: false,
      error: { code: 'not_found', message: 'm', hint: 'h', fields: ['items'] },
    });
    expect(
      modelResultOf({
        ...identity,
        status: 'rejected',
        error: { code: 'unknown_tool', message: 'm' },
      }),
    ).toEqual({ ok: false, error: { code: 'unknown_tool', message: 'm' } });
  });
});
