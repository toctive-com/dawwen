// SPDX-License-Identifier: AGPL-3.0-only
// The confirmation state machine of agent tool calls (E3 F3.4 Behavior 2, T3.4-02): every legal move, every illegal
// one, and the 24 h window at its edge.
import { describe, expect, test } from 'vitest';
import {
  CONFIRMATION_TTL_MS,
  confirmationExpiresAt,
  decideToolCall,
  entityRefOf,
  isConfirmationExpired,
  TERMINAL_TOOL_CALL_STATUSES,
  TOOL_CALL_EVENTS,
  TOOL_CALL_MOVES,
  TOOL_CALL_STATUSES,
  type ToolCallEvent,
  type ToolCallStatus,
  transitionToolCall,
} from './confirmation.js';

/** The machine of the spec, written out by hand: a change to the code must change this table too. */
const LEGAL: readonly [ToolCallStatus, ToolCallEvent, ToolCallStatus][] = [
  ['proposed', 'hold', 'awaiting_confirmation'],
  ['proposed', 'execute', 'executed'],
  ['proposed', 'fail', 'failed'],
  ['awaiting_confirmation', 'approve', 'approved'],
  ['awaiting_confirmation', 'reject', 'rejected'],
  ['awaiting_confirmation', 'expire', 'expired'],
  ['approved', 'execute', 'executed'],
  ['approved', 'fail', 'failed'],
  ['approved', 'repreview', 'awaiting_confirmation'],
];

describe('[F3.4] the moves of a tool call', () => {
  test.each(LEGAL)('%s --%s--> %s', (from, event, to) => {
    expect(transitionToolCall(from, event)).toEqual({ ok: true, to });
  });

  const illegal = TOOL_CALL_STATUSES.flatMap((from) =>
    TOOL_CALL_EVENTS.filter(
      (event) =>
        !LEGAL.some(([legalFrom, legalEvent]) => legalFrom === from && legalEvent === event),
    ).map((event) => [from, event] as const),
  );

  test('every other pair of status and event is refused, and there are 8 × 7 − 9 of them', () => {
    expect(illegal).toHaveLength(
      TOOL_CALL_STATUSES.length * TOOL_CALL_EVENTS.length - LEGAL.length,
    );
  });

  test.each(illegal)('%s --%s--> refused', (from, event) => {
    expect(transitionToolCall(from, event)).toEqual({ ok: false, from, event });
  });

  test('nothing runs without the owner once a call waits: no execute, fail or repreview from awaiting', () => {
    for (const event of ['execute', 'fail', 'repreview'] as const) {
      expect(transitionToolCall('awaiting_confirmation', event).ok).toBe(false);
    }
  });

  test('a decided or finished call is never decided again (double approve, approve after reject or expiry)', () => {
    for (const from of ['approved', 'rejected', 'expired', 'executed', 'failed'] as const) {
      expect(transitionToolCall(from, 'approve').ok).toBe(false);
      expect(transitionToolCall(from, 'reject').ok).toBe(false);
    }
  });

  test('an approved call does not expire: the owner decided in time, the run is what is left', () => {
    expect(transitionToolCall('approved', 'expire').ok).toBe(false);
  });

  test('rejected, executed, failed, expired and cancelled are final', () => {
    expect([...TERMINAL_TOOL_CALL_STATUSES].sort()).toEqual(
      ['cancelled', 'executed', 'expired', 'failed', 'rejected'].sort(),
    );
    for (const from of TERMINAL_TOOL_CALL_STATUSES) {
      for (const event of TOOL_CALL_EVENTS) expect(transitionToolCall(from, event).ok).toBe(false);
    }
  });

  test('the moves the database trigger allows are exactly the legal ones, without events', () => {
    const pairs = new Set(LEGAL.map(([from, , to]) => `${from}>${to}`));
    expect(new Set(TOOL_CALL_MOVES.map(([from, to]) => `${from}>${to}`))).toEqual(pairs);
  });
});

describe('[F3.4] the 24 h window', () => {
  const shown = new Date('2027-01-02T09:00:00.000Z');
  const expiresAt = confirmationExpiresAt(shown);

  test('closes 24 hours after the card is shown', () => {
    expect(CONFIRMATION_TTL_MS).toBe(86_400_000);
    expect(expiresAt.toISOString()).toBe('2027-01-03T09:00:00.000Z');
  });

  test('is open one millisecond before its end and closed at its end and after', () => {
    expect(isConfirmationExpired(expiresAt, new Date(expiresAt.getTime() - 1))).toBe(false);
    expect(isConfirmationExpired(expiresAt, expiresAt)).toBe(true);
    expect(isConfirmationExpired(expiresAt, new Date(expiresAt.getTime() + 1))).toBe(true);
  });
});

describe('[F3.4] the owner decides a card', () => {
  const expiresAt = new Date('2027-01-03T09:00:00.000Z');
  const waiting = { status: 'awaiting_confirmation' as const, expiresAt, cardVersion: 1 };
  const approve = { decision: 'approve' as const, cardVersion: 1 };
  const reject = { decision: 'reject' as const, cardVersion: 1 };
  const before = new Date(expiresAt.getTime() - 1);

  test('approve and reject inside the window', () => {
    expect(decideToolCall(waiting, approve, before)).toEqual({ ok: true, to: 'approved' });
    expect(decideToolCall(waiting, reject, before)).toEqual({ ok: true, to: 'rejected' });
  });

  test('[F3.4 edge] an approve at the end of the window or later expires the call instead', () => {
    expect(decideToolCall(waiting, approve, expiresAt)).toEqual({ ok: false, reason: 'expired' });
    expect(decideToolCall(waiting, reject, new Date(expiresAt.getTime() + 60_000))).toEqual({
      ok: false,
      reason: 'expired',
    });
  });

  test('a waiting call without a window is treated as closed, never as open for ever', () => {
    expect(decideToolCall({ ...waiting, expiresAt: null }, approve, before)).toEqual({
      ok: false,
      reason: 'expired',
    });
  });

  test('[F3.4 edge] a decision on an older card than the one waiting changes nothing', () => {
    const reissued = { ...waiting, cardVersion: 2 };
    expect(decideToolCall(reissued, approve, before)).toEqual({
      ok: false,
      reason: 'card_changed',
      cardVersion: 2,
    });
    expect(decideToolCall(reissued, reject, before)).toMatchObject({ reason: 'card_changed' });
    expect(decideToolCall(reissued, { ...approve, cardVersion: 2 }, before)).toEqual({
      ok: true,
      to: 'approved',
    });
    // Even after the window: the old card is not expired by a decision that was not about the current one.
    expect(decideToolCall(reissued, approve, expiresAt)).toMatchObject({ reason: 'card_changed' });
  });

  test.each(TOOL_CALL_STATUSES.filter((status) => status !== 'awaiting_confirmation'))(
    'a call that is %s is not waiting: the decision changes nothing and says its status',
    (status) => {
      expect(decideToolCall({ status, expiresAt, cardVersion: 1 }, approve, before)).toEqual({
        ok: false,
        reason: 'not_awaiting',
        status,
      });
    },
  );
});

test('the key of a row a card shows', () => {
  expect(entityRefOf('items', 'abc')).toBe('items:abc');
});
