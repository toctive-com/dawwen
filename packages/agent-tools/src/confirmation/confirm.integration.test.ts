// SPDX-License-Identifier: AGPL-3.0-only
// The owner's decision on a confirmation card, on Postgres (E3 F3.4 Behaviors 2 and 4, AC1, AC2, T3.4-02): nothing
// changes until approve, reject leaves the data untouched, an approve after a row of the card changed shows a new card
// and writes nothing, the 24 h window at its edge, a newer turn that changes a row of the card, and the races: two
// approvals of one call, an approve against the expiry job, and an approve after the expiry.
import {
  type AnyCommand,
  confirmationExpiresAt,
  createItem,
  createWorkspace,
  type Session,
  setPriority,
  updateItem,
} from '@dawwen/core';
import {
  createDatabase,
  type Database,
  expireDueToolCalls,
  migrate,
  runCommand,
  schema,
  type Transaction,
} from '@dawwen/db';
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import { eq, inArray } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { defineTool } from '../define.js';
import {
  type ExecutorDependencies,
  executeToolCall,
  type ToolCallRequest,
  type TurnContext,
} from '../executor/execute.js';
import { toolRegistry } from '../registry.js';
import { bulkAbove, defineToolSchema, type PreviewLocale } from '../schema/index.js';
import { type ConfirmResult, confirmToolCall } from './decide.js';
import { recordToolCallOutcome } from './record.js';

const { action_groups, agent_tool_calls, items, tenants, users } = schema;

const [A, B] = [testId(1), testId(2)];
const session: Session = { tenantId: A, userId: testId(11) };
const other: Session = { tenantId: B, userId: testId(12) };
/** A second user of the owner's tenant. */
const colleague: Session = { tenantId: A, userId: testId(13) };
const now = new Date('2027-01-02T09:00:00.000Z');
const conversationId = testId(21);

let count = 1000;
const newId = () => testId(count++);

/** Renames items; more than 5 is `bulk`, so it waits for the owner. */
const renameMany = defineTool(
  defineToolSchema({
    name: 'items.update',
    description: 'Rename items. e.g. «سمّي دول كلهم فواتير»',
    input: z.strictObject({
      item_ids: z.array(z.uuid()).min(1).max(20),
      title: z.string().min(1),
    }),
    tier: 'write',
    risk: ({ item_ids }) => bulkAbove(item_ids.length),
    describe: ({ item_ids }, { t }) => t('tools.items.update', { count: item_ids.length }),
    scope: 'workspace',
  }),
  {
    command: updateItem,
    args: ({ item_ids, title }) => item_ids.map((id) => ({ id, patch: { title } })),
    project: ({ changes }) => ({ changed: changes.length }),
  },
);

const tools = toolRegistry([renameMany]);

let postgres: TestPostgres;
let owner: pg.Client;
let db: Database;
let deps: ExecutorDependencies;
let workspace = '';

const preview = (locale: PreviewLocale) => ({
  locale,
  t: (key: string, values?: Readonly<Record<string, unknown>>) =>
    `${locale}:${key}${values ? JSON.stringify(values) : ''}`,
});

/** The dependencies with the clock at `at`. */
const at = (moment: Date): ExecutorDependencies => ({ ...deps, now: () => moment });

const asOwner = (tx: Transaction, command: AnyCommand, args: unknown) =>
  runCommand(tx, command, args, {
    session,
    origin: { source: 'ui', actor: { kind: 'user', user_id: session.userId } },
    now,
    newId,
  });

beforeAll(async () => {
  postgres = await startPostgres();
  const { ownerUrl, appUrl } = await postgres.createDatabase();
  await migrate(ownerUrl);
  owner = new pg.Client({ connectionString: ownerUrl });
  await owner.connect();
  for (const { tenantId, userId } of [session, other, colleague]) {
    const all = drizzle(owner);
    if (userId !== colleague.userId) await all.insert(tenants).values({ id: tenantId, name: 'x' });
    await all.insert(users).values({
      id: userId,
      tenant_id: tenantId,
      locale: 'ar',
      timezone: 'Africa/Cairo',
      email: `${userId}@example.com`,
      display_name: 'x',
      role: userId === colleague.userId ? 'member' : 'owner',
    });
  }
  // Enough connections for two confirmations and the expiry job at once.
  db = createDatabase(appUrl, { max: 6, onError: () => undefined });
  deps = { db, tools, now: () => now, newId, preview };
  workspace = newId();
  await db.withTenant(session, (tx) =>
    asOwner(tx, createWorkspace, { id: workspace, name: 'مكتب', sort_key: 'a0' }),
  );
}, 120_000);
afterAll(async () => {
  await db.close();
  await owner.end();
  await postgres.stop();
}, CONTAINER_STOP_MS);

const policy = (): ConfirmRequestTurn => ({
  session,
  channel: 'app',
  tainted: false,
  allowed: new Set(tools.names),
  externalRequested: false,
  workspaceId: workspace,
});
type ConfirmRequestTurn = Omit<TurnContext, 'approval' | 'turnId'>;

/** Six notes of the owner: a rename of all of them is `bulk`. */
async function notes(n = 6): Promise<string[]> {
  const ids = Array.from({ length: n }, newId);
  await db.withTenant(session, async (tx) => {
    for (const [index, id] of ids.entries()) {
      await asOwner(tx, createItem, {
        id,
        workspace_id: workspace,
        type: 'note',
        title: `فاتورة ${index}`,
      });
    }
  });
  return ids;
}

const titlesOf = (ids: readonly string[]) =>
  db.withTenant(session, async (tx) => {
    const rows = await tx
      .select({ id: items.id, title: items.title })
      .from(items)
      .where(inArray(items.id, [...ids]));
    return new Map(rows.map((row) => [row.id, row.title]));
  });

const callRow = (id: string) =>
  db.withTenant(session, async (tx) => {
    const [row] = await tx.select().from(agent_tool_calls).where(eq(agent_tool_calls.id, id));
    if (!row) throw new Error('no call');
    return row;
  });

const agentGroupsOf = (toolCallId: string) =>
  db.withTenant(session, async (tx) =>
    (await tx.select().from(action_groups).where(eq(action_groups.source, 'agent'))).filter(
      (group) => group.source_ref?.['tool_call_id'] === toolCallId,
    ),
  );

/** The model proposes to rename `itemIds` in a turn: the call waits for the owner and its card is recorded. */
async function propose(itemIds: readonly string[], turnId = newId(), moment = now) {
  const request: ToolCallRequest = {
    name: 'items__update',
    args: { item_ids: itemIds, title: 'اتنقلت للأرشيف' },
    conversationId,
    messageId: newId(),
    index: 0,
  };
  const turn: TurnContext = { ...policy(), turnId, approval: null };
  const outcome = await executeToolCall(request, turn, at(moment));
  if (outcome.status !== 'awaiting_confirmation') throw new Error(`not held: ${outcome.status}`);
  const { call } = await db.withTenant(session, (tx) =>
    recordToolCallOutcome(tx, request, turn, outcome, moment),
  );
  return call;
}

/** Until a session of the test database waits for a row lock. */
async function waitForLockWait() {
  for (let tries = 0; tries < 200; tries++) {
    const { rows } = await owner.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM pg_locks WHERE NOT granted`,
    );
    if ((rows[0]?.n ?? 0) > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('Nothing waited for a lock');
}

const decide = (
  toolCallId: string,
  decision: 'approve' | 'reject',
  moment = now,
  turn = policy(),
  /** The card decided on: the first one unless a test says otherwise. */
  cardVersion = 1,
): Promise<ConfirmResult> =>
  confirmToolCall({ toolCallId, decision, cardVersion, turn }, at(moment));

describe('[F3.4-AC1] nothing changes until approve', () => {
  test('a bulk call waits with its card, its rows and a 24 h window, and writes nothing', async () => {
    const ids = await notes();
    const call = await propose(ids);
    expect(call).toMatchObject({
      status: 'awaiting_confirmation',
      risk: 'bulk',
      escalations: ['bulk'],
      expires_at: confirmationExpiresAt(now),
      decided_at: null,
    });
    expect([...call.entity_refs].sort()).toEqual(ids.map((id) => `items:${id}`).sort());
    expect(call.preview_fingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(call.preview).toEqual({
      ar: 'ar:tools.items.update{"count":6}',
      en: 'en:tools.items.update{"count":6}',
    });
    expect([...(await titlesOf(ids)).values()]).not.toContain('اتنقلت للأرشيف');
    expect(await agentGroupsOf(call.id)).toEqual([]);
  });

  test('reject leaves the data untouched and the call rejected', async () => {
    const ids = await notes();
    const call = await propose(ids);
    const before = await titlesOf(ids);
    const result = await decide(call.id, 'reject');
    expect(result).toMatchObject({
      status: 'rejected',
      call: { status: 'rejected', decided_at: now },
    });
    expect(await titlesOf(ids)).toEqual(before);
    expect(await agentGroupsOf(call.id)).toEqual([]);
  });

  test('approve runs the call once, in one action group that the call names', async () => {
    const ids = await notes();
    const call = await propose(ids);
    const later = new Date(now.getTime() + 60_000);
    const result = await decide(call.id, 'approve', later);
    expect(result.status).toBe('executed');
    const [group, ...more] = await agentGroupsOf(call.id);
    expect(more).toEqual([]);
    expect(await callRow(call.id)).toMatchObject({
      status: 'executed',
      decided_at: later,
      action_group_id: group?.id,
      result: { ok: true, result: { changed: 6 } },
    });
    expect(new Set((await titlesOf(ids)).values())).toEqual(new Set(['اتنقلت للأرشيف']));
  });

  test('a decided call is not decided again: approve after reject, reject after approve', async () => {
    const rejected = await propose(await notes());
    await decide(rejected.id, 'reject');
    expect(await decide(rejected.id, 'approve')).toMatchObject({
      status: 'conflict',
      call: { status: 'rejected' },
    });
    const approved = await propose(await notes());
    await decide(approved.id, 'approve');
    expect(await decide(approved.id, 'reject')).toMatchObject({
      status: 'conflict',
      call: { status: 'executed' },
    });
    expect(await agentGroupsOf(approved.id)).toHaveLength(1);
  });

  test('another tenant cannot decide the call: it does not exist for them', async () => {
    const call = await propose(await notes());
    const theirs = { ...policy(), session: other };
    expect(await decide(call.id, 'approve', now, theirs)).toEqual({ status: 'not_found' });
    expect((await callRow(call.id)).status).toBe('awaiting_confirmation');
  });

  test('another user of the same tenant cannot decide the call: it does not exist for them', async () => {
    const call = await propose(await notes());
    const theirs = { ...policy(), session: colleague };
    expect(await decide(call.id, 'approve', now, theirs)).toEqual({ status: 'not_found' });
    expect(await decide(call.id, 'reject', now, theirs)).toEqual({ status: 'not_found' });
    expect(await callRow(call.id)).toMatchObject({
      status: 'awaiting_confirmation',
      decided_at: null,
    });
    expect(await agentGroupsOf(call.id)).toEqual([]);
  });
});

describe('[F3.4-AC2] approve after a row of the card changed', () => {
  test('shows a new card with a new window and writes nothing over the owner’s change', async () => {
    const ids = await notes();
    const call = await propose(ids);
    const [changed = ''] = ids;
    await db.withTenant(session, (tx) =>
      asOwner(tx, updateItem, { id: changed, patch: { title: 'غيّرتها أنا' } }),
    );
    const later = new Date(now.getTime() + 3_600_000);
    const result = await decide(call.id, 'approve', later);
    expect(result).toMatchObject({
      status: 'repreviewed',
      outcome: { status: 'awaiting_confirmation', stale: true },
      call: {
        status: 'awaiting_confirmation',
        repreviewed_at: later,
        expires_at: confirmationExpiresAt(later),
        decided_at: null,
      },
    });
    expect(result.status === 'repreviewed' && result.call.preview_fingerprint).not.toBe(
      call.preview_fingerprint,
    );
    expect((await titlesOf([changed])).get(changed)).toBe('غيّرتها أنا');
    expect(await agentGroupsOf(call.id)).toEqual([]);

    expect(result.status === 'repreviewed' && result.call.card_version).toBe(2);
    // An approve of the old card changes nothing; the owner approves the new one: it runs on the rows as they are now.
    expect(await decide(call.id, 'approve', later)).toMatchObject({
      status: 'conflict',
      call: { status: 'awaiting_confirmation', card_version: 2 },
    });
    expect((await decide(call.id, 'approve', later, policy(), 2)).status).toBe('executed');
    expect((await titlesOf([changed])).get(changed)).toBe('اتنقلت للأرشيف');
    expect(await agentGroupsOf(call.id)).toHaveLength(1);
  });

  test('an owner change that commits while the approve checks the card is seen, not written over', async () => {
    const ids = await notes();
    const call = await propose(ids);
    const [changed = ''] = ids;
    let release = () => undefined as void;
    const released = new Promise<void>((resolve) => (release = resolve));
    let locked = () => undefined as void;
    const isLocked = new Promise<void>((resolve) => (locked = resolve));
    // The owner's edit from the app holds the row, uncommitted, when the approve arrives.
    const edit = db.withTenant(session, async (tx) => {
      await asOwner(tx, updateItem, { id: changed, patch: { title: 'غيّرتها وهو بيأكد' } });
      locked();
      await released;
    });
    await isLocked;
    const approving = decide(call.id, 'approve');
    try {
      await waitForLockWait();
    } finally {
      release();
    }
    await edit;
    const result = await approving;
    expect(result.status).toBe('repreviewed');
    expect((await titlesOf([changed])).get(changed)).toBe('غيّرتها وهو بيأكد');
    expect(await agentGroupsOf(call.id)).toEqual([]);
  });

  test('a change of another field of a row the card shows counts too', async () => {
    const ids = await notes();
    const call = await propose(ids);
    await db.withTenant(session, (tx) =>
      asOwner(tx, setPriority, { id: ids[3] ?? '', priority: 1 }),
    );
    expect((await decide(call.id, 'approve')).status).toBe('repreviewed');
    expect(await agentGroupsOf(call.id)).toEqual([]);
  });

  test('a row the card shows that was deleted since: the command refuses it, nothing is written', async () => {
    const ids = await notes();
    const call = await propose(ids);
    await owner.query(`SELECT set_config('app.tenant_id', $1, false)`, [A]);
    await owner.query(`UPDATE items SET deleted_at = $2 WHERE id = $1`, [ids[0], now]);
    const result = await decide(call.id, 'approve');
    expect(result).toMatchObject({ status: 'failed', call: { status: 'failed' } });
    expect(await agentGroupsOf(call.id)).toEqual([]);
    expect(new Set((await titlesOf(ids.slice(1))).values())).not.toContain('اتنقلت للأرشيف');
  });
});

describe('[F3.4] the 24 h window', () => {
  test('[F3.4 edge] an approve one millisecond before the end runs', async () => {
    const call = await propose(await notes());
    const justBefore = new Date(confirmationExpiresAt(now).getTime() - 1);
    expect((await decide(call.id, 'approve', justBefore)).status).toBe('executed');
  });

  test('[F3.4 edge] an approve at the end of the window expires the call and runs nothing', async () => {
    const ids = await notes();
    const call = await propose(ids);
    const result = await decide(call.id, 'approve', confirmationExpiresAt(now));
    expect(result).toMatchObject({ status: 'expired', call: { status: 'expired' } });
    expect(await agentGroupsOf(call.id)).toEqual([]);
  });

  test('an approve after the expiry job expired the call says so and runs nothing', async () => {
    const call = await propose(await notes());
    const end = confirmationExpiresAt(now);
    const expired = await db.withTenant(session, (tx) =>
      expireDueToolCalls(tx, { now: end, limit: 100 }),
    );
    expect(expired).toContain(call.id);
    // Even with a device clock behind: the server's state decides.
    expect(await decide(call.id, 'approve', now)).toMatchObject({
      status: 'expired',
      call: { status: 'expired', decided_at: end },
    });
    expect(await agentGroupsOf(call.id)).toEqual([]);
  });

  test('a newer turn that changes a row of the card expires it; the same turn does not', async () => {
    const ids = await notes();
    const older = await propose(ids);
    const sameTurn = await propose(ids.slice(0, 6), older.turn_id);
    // A newer turn renames one of the items (a single write, not held).
    const newer = newId();
    const request: ToolCallRequest = {
      name: 'items__update',
      args: { item_ids: [ids[2]], title: 'من الدور الجديد' },
      conversationId,
      messageId: newId(),
      index: 0,
    };
    const turn: TurnContext = { ...policy(), turnId: newer, approval: null };
    const outcome = await executeToolCall(request, turn, deps);
    expect(outcome.status).toBe('executed');
    const recorded = await db.withTenant(session, (tx) =>
      recordToolCallOutcome(tx, request, turn, outcome, now),
    );
    expect(recorded.expired.sort()).toEqual([older.id, sameTurn.id].sort());
    expect(await decide(older.id, 'approve')).toMatchObject({ status: 'expired' });
  });
});

describe('[F3.4 edge] races', () => {
  test('[F3.4-AC8] two approvals of one call at once: it runs once, the other sees it executed', async () => {
    const ids = await notes();
    const call = await propose(ids);
    const results = await Promise.all([decide(call.id, 'approve'), decide(call.id, 'approve')]);
    expect(results.map(({ status }) => status).sort()).toEqual(['conflict', 'executed']);
    const conflict = results.find(({ status }) => status === 'conflict');
    expect(conflict).toMatchObject({ call: { status: 'executed' } });
    expect(await agentGroupsOf(call.id)).toHaveLength(1);
  });

  test('[F3.4-AC2] two approvals of a card a row of which the owner changed: one re-issues it, the other changes nothing', async () => {
    const ids = await notes();
    const call = await propose(ids);
    const [changed = ''] = ids;
    await db.withTenant(session, (tx) =>
      asOwner(tx, updateItem, { id: changed, patch: { title: 'غيّرتها قبل ما أأكد' } }),
    );
    const results = await Promise.all([decide(call.id, 'approve'), decide(call.id, 'approve')]);
    expect(results.map(({ status }) => status).sort()).toEqual(['conflict', 'repreviewed']);
    expect(results.find(({ status }) => status === 'conflict')).toMatchObject({
      call: { status: 'awaiting_confirmation', card_version: 2 },
    });
    expect((await titlesOf([changed])).get(changed)).toBe('غيّرتها قبل ما أأكد');
    expect(await agentGroupsOf(call.id)).toEqual([]);
  });

  test('approve and reject at once: exactly one decision wins', async () => {
    const ids = await notes();
    const call = await propose(ids);
    const before = await titlesOf(ids);
    const results = await Promise.all([decide(call.id, 'approve'), decide(call.id, 'reject')]);
    const statuses = results.map(({ status }) => status).sort();
    expect([
      ['conflict', 'executed'],
      ['conflict', 'rejected'],
    ]).toContainEqual(statuses);
    const groups = await agentGroupsOf(call.id);
    if (statuses.includes('rejected')) {
      expect(groups).toEqual([]);
      expect(await titlesOf(ids)).toEqual(before);
    } else expect(groups).toHaveLength(1);
  });

  test('an approve racing the expiry job: either it ran or it expired, never both', async () => {
    const end = confirmationExpiresAt(now);
    const justBefore = new Date(end.getTime() - 1);
    const seen = new Set<string>();
    for (let round = 0; round < 8; round++) {
      const call = await propose(await notes());
      const [result, expired] = await Promise.all([
        decide(call.id, 'approve', justBefore),
        db.withTenant(session, (tx) => expireDueToolCalls(tx, { now: end, limit: 100 })),
      ]);
      const row = await callRow(call.id);
      const groups = await agentGroupsOf(call.id);
      seen.add(row.status);
      if (row.status === 'executed') {
        expect(result.status).toBe('executed');
        expect(expired).not.toContain(call.id);
        expect(groups).toHaveLength(1);
      } else {
        expect(row.status).toBe('expired');
        expect(expired).toContain(call.id);
        expect(result).toMatchObject({ status: 'expired' });
        expect(groups).toEqual([]);
      }
    }
    expect([...seen].every((status) => ['executed', 'expired'].includes(status))).toBe(true);
  });

  test('the expiry job skips the call an approve holds, and finds nothing to expire after it', async () => {
    const call = await propose(await notes());
    const end = confirmationExpiresAt(now);
    let release = () => undefined as void;
    const released = new Promise<void>((resolve) => (release = resolve));
    let locked = () => undefined as void;
    const isLocked = new Promise<void>((resolve) => (locked = resolve));
    // A decision that holds the row while the job runs.
    const holding = db.withTenant(session, async (tx) => {
      await tx
        .select()
        .from(agent_tool_calls)
        .where(eq(agent_tool_calls.id, call.id))
        .for('update');
      locked();
      await released;
    });
    await isLocked;
    expect(
      await db.withTenant(session, (tx) => expireDueToolCalls(tx, { now: end, limit: 100 })),
    ).not.toContain(call.id);
    release();
    await holding;
    expect((await decide(call.id, 'approve', new Date(end.getTime() - 1))).status).toBe('executed');
    expect(
      await db.withTenant(session, (tx) => expireDueToolCalls(tx, { now: end, limit: 100 })),
    ).not.toContain(call.id);
  });

  test('the expiry job first, then the approve: expired, nothing runs', async () => {
    const call = await propose(await notes());
    const end = confirmationExpiresAt(now);
    await db.withTenant(session, (tx) => expireDueToolCalls(tx, { now: end, limit: 100 }));
    expect(await decide(call.id, 'approve', new Date(end.getTime() - 1))).toMatchObject({
      status: 'expired',
    });
    expect(await agentGroupsOf(call.id)).toEqual([]);
  });
});
