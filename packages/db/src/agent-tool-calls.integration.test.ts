// SPDX-License-Identifier: AGPL-3.0-only
// The confirmation state of agent tool calls on Postgres (E3 F3.4 Behavior 2, 02-architecture §2.9, T3.4-02, migration
// 0042): the trigger holds exactly core's moves whoever writes, the constraints of a waiting call, the owner column,
// idempotent recording, the expiry job at the edge of the window and beside a decision that holds the row, and the expiry
// of waiting cards that a newer turn made out of date. Approve, reject and their races with the executor are in
// packages/agent-tools (confirm.integration.test.ts).
import {
  confirmationExpiresAt,
  TOOL_CALL_MOVES,
  TOOL_CALL_STATUSES,
  type ToolCallStatus,
} from '@dawwen/core';
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import { eq } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import {
  expireDueToolCalls,
  expireOverlappingToolCalls,
  IllegalToolCallMove,
  lockToolCall,
  moveToolCall,
  type NewToolCall,
  recordToolCall,
} from './agent-tool-calls.js';
import { createDatabase, type Database } from './database.js';
import { migrate } from './migrate.js';
import { agent_tool_calls, tenants, users } from './schema/index.js';

const [A, B] = [testId(1), testId(2)] as const;
const [MONA, HASSAN] = [testId(10), testId(11)] as const;
const monaScope = { tenantId: A, userId: MONA };
const CONVERSATION = testId(20);
const [TURN_1, TURN_2] = [testId(21), testId(22)] as const;
const now = new Date('2027-01-02T09:00:00.000Z');
const HOUR_MS = 3_600_000;

let postgres: TestPostgres;
let client: pg.Client;
let owner: NodePgDatabase;
let app: Database;
let count = 100;
const newId = () => testId(count++);

beforeAll(async () => {
  postgres = await startPostgres();
  const urls = await postgres.createDatabase();
  await migrate(urls.ownerUrl);
  client = new pg.Client({ connectionString: urls.ownerUrl });
  await client.connect();
  owner = drizzle(client);
  app = createDatabase(urls.appUrl, { max: 4, onError: () => undefined });
  for (const [tenant_id, id] of [
    [A, MONA],
    [B, HASSAN],
  ] as const) {
    await owner.insert(tenants).values({ id: tenant_id, name: tenant_id });
    await owner.insert(users).values({
      id,
      tenant_id,
      email: `${id}@example.com`,
      display_name: 'منى',
      locale: 'ar',
      timezone: 'Africa/Cairo',
      role: 'owner',
    });
  }
}, 120_000);
afterAll(async () => {
  await app.close();
  await client.end();
  await postgres.stop();
}, CONTAINER_STOP_MS);

/** A call with every column a status needs filled, so that only the move itself can be refused. */
function callOf(patch: Partial<NewToolCall> = {}): NewToolCall {
  const id = newId();
  return {
    id,
    tenant_id: A,
    user_id: MONA,
    conversation_id: CONVERSATION,
    turn_id: TURN_1,
    message_id: newId(),
    call_index: 0,
    tool_name: 'items.complete',
    args: { item_ids: [testId(50)] },
    risk: 'bulk',
    status: 'awaiting_confirmation',
    idempotency_key: `key-${id}`,
    result: { ok: true },
    preview: { ar: 'خلّص ٦ مهام', en: 'Complete 6 tasks' },
    entity_refs: [`items:${testId(50)}`],
    preview_fingerprint: 'fingerprint',
    expires_at: confirmationExpiresAt(now),
    decided_at: now,
    ...patch,
  };
}

const insert = (call: NewToolCall) =>
  app.withTenant(monaScope, (tx) => tx.insert(agent_tool_calls).values(call));

const statusOf = async (id: string) => {
  const [row] = await owner
    .select({ status: agent_tool_calls.status })
    .from(agent_tool_calls)
    .where(eq(agent_tool_calls.id, id));
  return row?.status;
};

/** A call in `status`, reached by legal moves only. */
async function callIn(status: ToolCallStatus): Promise<string> {
  const start: ToolCallStatus =
    status === 'approved' || status === 'rejected' || status === 'expired'
      ? 'awaiting_confirmation'
      : status;
  const call = callOf({ status: start });
  await insert(call);
  if (start !== status) {
    await app.withTenant(monaScope, (tx) =>
      tx.update(agent_tool_calls).set({ status }).where(eq(agent_tool_calls.id, call.id)),
    );
  }
  return call.id;
}

describe('[F3.4] the database holds the state machine whoever writes', () => {
  const legal = new Set(TOOL_CALL_MOVES.map(([from, to]) => `${from}>${to}`));
  // `cancelled` is reached only by the cancel window of T3.4-06; no move of this machine starts from it.
  const reachable = TOOL_CALL_STATUSES.filter((status) => status !== 'cancelled');
  const pairs = reachable.flatMap((from) =>
    TOOL_CALL_STATUSES.filter((to) => to !== from).map((to) => [from, to] as const),
  );

  test.each(pairs)('%s → %s is allowed exactly when core allows it', async (from, to) => {
    const id = await callIn(from);
    const move = app.withTenant(monaScope, (tx) =>
      tx.update(agent_tool_calls).set({ status: to }).where(eq(agent_tool_calls.id, id)),
    );
    if (legal.has(`${from}>${to}`)) {
      await move;
      expect(await statusOf(id)).toBe(to);
    } else {
      await expect(move).rejects.toMatchObject({ constraint: 'agent_tool_calls_status_move' });
      expect(await statusOf(id)).toBe(from);
    }
  });

  test.each(['approved', 'rejected', 'expired', 'cancelled'] as const)(
    'a call cannot start as %s: nobody approves a card that was never shown',
    async (status) => {
      await expect(insert(callOf({ status }))).rejects.toMatchObject({
        constraint: 'agent_tool_calls_status_move',
      });
    },
  );

  test('not even the table owner skips a move', async () => {
    const id = await callIn('awaiting_confirmation');
    await expect(
      owner.update(agent_tool_calls).set({ status: 'executed' }).where(eq(agent_tool_calls.id, id)),
    ).rejects.toMatchObject({ cause: { constraint: 'agent_tool_calls_status_move' } });
  });
});

describe('[F3.4] the constraints of a call', () => {
  test.each([
    ['without a window', { expires_at: null }],
    ['without a card', { preview: null }],
    ['without a fingerprint', { preview_fingerprint: null }],
  ])('a waiting call %s is refused', async (_name, patch) => {
    await expect(insert(callOf(patch))).rejects.toMatchObject({
      constraint: 'agent_tool_calls_awaiting_check',
    });
  });

  test('an executed call has a result, a decided one its moment, and only a failed one may lack a risk', async () => {
    await expect(insert(callOf({ status: 'executed', result: null }))).rejects.toMatchObject({
      constraint: 'agent_tool_calls_executed_check',
    });
    await expect(insert(callOf({ status: 'executed', risk: null }))).rejects.toMatchObject({
      constraint: 'agent_tool_calls_risk_check',
    });
    await insert(callOf({ status: 'failed', risk: null }));
    const id = await callIn('awaiting_confirmation');
    await expect(
      app.withTenant(monaScope, (tx) =>
        tx
          .update(agent_tool_calls)
          .set({ status: 'approved', decided_at: null })
          .where(eq(agent_tool_calls.id, id)),
      ),
    ).rejects.toMatchObject({ constraint: 'agent_tool_calls_decided_check' });
  });

  test('a card version starts at 1 and is never below it', async () => {
    const call = callOf();
    await insert(call);
    const [row] = await owner
      .select({ card_version: agent_tool_calls.card_version })
      .from(agent_tool_calls)
      .where(eq(agent_tool_calls.id, call.id));
    expect(row?.card_version).toBe(1);
    await expect(insert(callOf({ card_version: 0 }))).rejects.toMatchObject({
      constraint: 'agent_tool_calls_card_version_check',
    });
  });

  test('the owner of a call never changes', async () => {
    const id = await callIn('awaiting_confirmation');
    await expect(
      owner.update(agent_tool_calls).set({ user_id: HASSAN }).where(eq(agent_tool_calls.id, id)),
    ).rejects.toMatchObject({
      cause: { message: 'user_id of agent_tool_calls cannot change' },
    });
  });

  test('another tenant does not see the call', async () => {
    const id = await callIn('awaiting_confirmation');
    const seen = await app.withTenant({ tenantId: B, userId: HASSAN }, (tx) =>
      lockToolCall(tx, id),
    );
    expect(seen).toBeUndefined();
  });
});

describe('[F3.4] recording and moving a call', () => {
  test('a retried step gets the row it recorded, unchanged', async () => {
    const call = callOf({ status: 'executed' });
    const first = await app.withTenant(monaScope, (tx) => recordToolCall(tx, call));
    const again = await app.withTenant(monaScope, (tx) =>
      recordToolCall(tx, { ...call, id: newId(), result: { other: true } }),
    );
    expect(again).toEqual(first);
  });

  test('a call refused without arguments keeps the JSON value null', async () => {
    const call = callOf({ status: 'failed', risk: null, args: null });
    const row = await app.withTenant(monaScope, (tx) => recordToolCall(tx, call));
    expect(row.args).toBeNull();
    const { rows } = await client.query<{ type: string }>(
      `SELECT jsonb_typeof(args) AS type FROM agent_tool_calls WHERE id = $1`,
      [call.id],
    );
    expect(rows).toEqual([{ type: 'null' }]);
  });

  test('a move the machine does not allow is refused before it reaches the database', async () => {
    const id = await callIn('awaiting_confirmation');
    await app.withTenant(monaScope, async (tx) => {
      const call = await lockToolCall(tx, id);
      if (!call) throw new Error('no call');
      await expect(moveToolCall(tx, call, 'execute')).rejects.toBeInstanceOf(IllegalToolCallMove);
    });
    expect(await statusOf(id)).toBe('awaiting_confirmation');
  });

  test('a move from a status the row no longer has changes nothing', async () => {
    const id = await callIn('rejected');
    await expect(
      app.withTenant(monaScope, (tx) =>
        moveToolCall(tx, { id, status: 'awaiting_confirmation' }, 'approve', { decided_at: now }),
      ),
    ).rejects.toBeInstanceOf(IllegalToolCallMove);
    expect(await statusOf(id)).toBe('rejected');
  });
});

describe('[F3.4] the expiry job', () => {
  /** Calls whose windows close at these offsets from `now`; the job runs at `now`. */
  async function waitingUntil(...offsetsMs: number[]) {
    await owner
      .delete(agent_tool_calls)
      .where(eq(agent_tool_calls.status, 'awaiting_confirmation'));
    const ids: string[] = [];
    for (const offset of offsetsMs) {
      const call = callOf({ expires_at: new Date(now.getTime() + offset), decided_at: null });
      await insert(call);
      ids.push(call.id);
    }
    return ids;
  }

  test('[F3.4 edge] expires a card at the end of its window and later, not a millisecond before', async () => {
    const [before, at, after] = await waitingUntil(1, 0, -HOUR_MS);
    const expired = await app.withTenant(monaScope, (tx) =>
      expireDueToolCalls(tx, { now, limit: 10 }),
    );
    expect(expired.sort()).toEqual([at, after].sort());
    expect(await statusOf(before ?? '')).toBe('awaiting_confirmation');
    const [row] = await owner
      .select()
      .from(agent_tool_calls)
      .where(eq(agent_tool_calls.id, at ?? ''));
    expect(row).toMatchObject({ status: 'expired', decided_at: now });
  });

  test('takes the oldest first, at most its limit, and the next run the rest', async () => {
    const [newest, oldest, middle] = await waitingUntil(-1, -3 * HOUR_MS, -HOUR_MS);
    const first = await app.withTenant(monaScope, (tx) =>
      expireDueToolCalls(tx, { now, limit: 2 }),
    );
    expect(first.sort()).toEqual([oldest, middle].sort());
    const second = await app.withTenant(monaScope, (tx) =>
      expireDueToolCalls(tx, { now, limit: 2 }),
    );
    expect(second).toEqual([newest]);
  });

  test('skips a card that a decision holds, and takes it on the next run if it still waits', async () => {
    const [held] = await waitingUntil(-1);
    let release = () => undefined as void;
    const released = new Promise<void>((resolve) => (release = resolve));
    let locked = () => undefined as void;
    const isLocked = new Promise<void>((resolve) => (locked = resolve));
    const decision = app.withTenant(monaScope, async (tx) => {
      await lockToolCall(tx, held ?? '');
      locked();
      await released;
    });
    await isLocked;
    const whileHeld = await app.withTenant(monaScope, (tx) =>
      expireDueToolCalls(tx, { now, limit: 10 }),
    );
    expect(whileHeld).toEqual([]);
    release();
    await decision;
    const after = await app.withTenant(monaScope, (tx) =>
      expireDueToolCalls(tx, { now, limit: 10 }),
    );
    expect(after).toEqual([held]);
  });

  test('never touches a call that is not waiting', async () => {
    await waitingUntil();
    const approved = await callIn('approved');
    await owner
      .update(agent_tool_calls)
      .set({ expires_at: new Date(now.getTime() - HOUR_MS) })
      .where(eq(agent_tool_calls.id, approved));
    const expired = await app.withTenant(monaScope, (tx) =>
      expireDueToolCalls(tx, { now, limit: 10 }),
    );
    expect(expired).toEqual([]);
    expect(await statusOf(approved)).toBe('approved');
  });
});

describe('[F3.4] a newer turn that changes the same rows expires the waiting card', () => {
  const ITEM = `items:${testId(60)}`;
  const OTHER_ITEM = `items:${testId(61)}`;

  test('only cards of older turns in the same conversation that show a changed row', async () => {
    await owner
      .delete(agent_tool_calls)
      .where(eq(agent_tool_calls.status, 'awaiting_confirmation'));
    const overlapping = callOf({ entity_refs: [OTHER_ITEM, ITEM], decided_at: null });
    const sameTurn = callOf({ entity_refs: [ITEM], turn_id: TURN_2, decided_at: null });
    const otherRows = callOf({ entity_refs: [OTHER_ITEM], decided_at: null });
    const otherConversation = callOf({
      entity_refs: [ITEM],
      conversation_id: testId(23),
      decided_at: null,
    });
    for (const call of [overlapping, sameTurn, otherRows, otherConversation]) await insert(call);

    const expired = await app.withTenant(monaScope, (tx) =>
      expireOverlappingToolCalls(tx, {
        conversationId: CONVERSATION,
        turnId: TURN_2,
        entityRefs: [ITEM],
        now,
      }),
    );
    expect(expired).toEqual([overlapping.id]);
    for (const call of [sameTurn, otherRows, otherConversation]) {
      expect(await statusOf(call.id)).toBe('awaiting_confirmation');
    }
  });

  test('a turn that changed nothing expires nothing', async () => {
    await expect(
      app.withTenant(monaScope, (tx) =>
        expireOverlappingToolCalls(tx, {
          conversationId: CONVERSATION,
          turnId: TURN_2,
          entityRefs: [],
          now,
        }),
      ),
    ).resolves.toEqual([]);
  });
});
