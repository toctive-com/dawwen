// SPDX-License-Identifier: AGPL-3.0-only
// The table of the morning brief (02-architecture §2.7, §2.13, E5 F5.2, T5.2-01, migration 0038): its constraints, its
// window, its tenant policy and `brief.markPlayed` on Postgres. The same command on every Repo is in the contract of
// core (`briefs/contract.ts`); the generic row-level security of every table is in rls.integration.test.ts.
import { BRIEF_LISTENED_MAX, markBriefPlayed } from '@dawwen/core';
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import { eq, sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { type CommandOrigin, runCommand } from '../commands/run.js';
import { createDatabase, type Database } from '../database.js';
import { migrate } from '../migrate.js';
import { sweepWindows } from '../sweep.js';
import { action_log, briefs, tenants, users } from './index.js';

const [A, B] = [testId(1), testId(2)] as const;
/** The owner of each tenant, and a second user of tenant A. */
const [MONA, SARA, HASSAN] = [testId(10), testId(11), testId(12)] as const;
const DAY_MS = 86_400_000;

let postgres: TestPostgres;
let client: pg.Client;
let db: NodePgDatabase;
let app: Database;
let ops: Database;

beforeAll(async () => {
  postgres = await startPostgres();
  const urls = await postgres.createDatabase();
  await migrate(urls.ownerUrl);
  client = new pg.Client({ connectionString: urls.ownerUrl });
  await client.connect();
  db = drizzle(client);
  app = createDatabase(urls.appUrl, { max: 2, onError: () => undefined });
  ops = createDatabase(urls.opsUrl, { max: 1, onError: () => undefined });
  for (const [tenant_id, people] of [
    [A, [MONA, SARA]],
    [B, [HASSAN]],
  ] as const) {
    await db.insert(tenants).values({ id: tenant_id, name: tenant_id });
    for (const id of people) {
      await db.insert(users).values({
        id,
        tenant_id,
        email: `${id}@example.com`,
        display_name: 'منى',
        locale: 'ar',
        timezone: 'Africa/Cairo',
        role: id === SARA ? 'member' : 'owner',
      });
    }
  }
}, 120_000);
afterAll(async () => {
  await app.close();
  await ops.close();
  await client.end();
  await postgres.stop();
}, CONTAINER_STOP_MS);

/** Drizzle wraps the database's error, which names the violated constraint. */
const violates = async (query: PromiseLike<unknown>, constraint: string) => {
  const error = await Promise.resolve(query).then(
    () => undefined,
    (reason: unknown) => reason,
  );
  expect((error as Error | undefined)?.cause, constraint).toMatchObject({ constraint });
};

let next = 100;
const fresh = () => testId(next++);
let day = 0;
/** A day of its own for each brief, so that the key of user and date never meets another test's. */
const freshDate = () => new Date(Date.UTC(2026, 0, 1) + day++ * DAY_MS).toISOString().slice(0, 10);

type Brief = typeof briefs.$inferInsert;
const brief = (change: Partial<Brief> = {}): Brief => ({
  id: fresh(),
  tenant_id: A,
  user_id: MONA,
  date: freshDate(),
  locale: 'ar',
  script: { sections: [{ kind: 'greeting', text: 'صباح الخير يا منى', refs: [] }] },
  script_hash: 'sha256:fixture',
  voice: 'fixture-voice',
  audio_object_key: 't/a/tts/brief.mp3',
  duration_ms: 118_000,
  status: 'ready',
  ...change,
});

describe('[§2.7] the constraints of briefs', () => {
  test('one brief per user and day; another user of the tenant has their own', async () => {
    const first = brief();
    await db.insert(briefs).values(first);
    await violates(
      db.insert(briefs).values(brief({ date: first.date })),
      'briefs_tenant_id_user_id_date_key',
    );
    await db.insert(briefs).values(brief({ user_id: SARA, date: first.date }));
  });

  test('a brief belongs to a user of its tenant', async () => {
    await violates(db.insert(briefs).values(brief({ user_id: HASSAN })), 'briefs_user_fk');
  });

  test('a ready brief has its audio; a text-only one does without', async () => {
    await violates(
      db.insert(briefs).values(brief({ audio_object_key: null })),
      'briefs_ready_check',
    );
    await db
      .insert(briefs)
      .values(brief({ status: 'text_only', audio_object_key: null, duration_ms: null }));
  });

  test('what was heard is between nothing and an hour, and only once the brief was played', async () => {
    await violates(db.insert(briefs).values(brief({ listened_ms: 1_000 })), 'briefs_played_check');
    await violates(
      db.insert(briefs).values(brief({ played_at: new Date(), listened_ms: -1 })),
      'briefs_listened_ms_check',
    );
    await violates(
      db
        .insert(briefs)
        .values(brief({ played_at: new Date(), listened_ms: BRIEF_LISTENED_MAX + 1 })),
      'briefs_listened_ms_check',
    );
    // Not before the UTC midnight before its day (`briefPlayedFloor`): a clock set back cannot reach the table.
    await violates(
      db
        .insert(briefs)
        .values(brief({ date: '2026-12-29', played_at: new Date('2026-12-27T23:59:59.999Z') })),
      'briefs_played_at_check',
    );
    await db
      .insert(briefs)
      .values(brief({ date: '2026-12-29', played_at: new Date('2026-12-28T00:00:00.000Z') }));
    await violates(
      db.insert(briefs).values(brief({ duration_ms: -1 })),
      'briefs_duration_ms_check',
    );
    await violates(
      db.insert(briefs).values(brief({ audio_object_key: '' })),
      'briefs_audio_object_key_check',
    );
    await violates(
      db.insert(briefs).values(brief({ script_hash: '' })),
      'briefs_script_hash_check',
    );
  });

  test("a new brief is scheduled, made from the owner's own content, not played, and on devices", async () => {
    const [row] = await db
      .insert(briefs)
      .values({ id: fresh(), tenant_id: A, user_id: MONA, date: freshDate(), locale: 'en' })
      .returning();
    expect(row).toMatchObject({
      status: 'scheduled',
      content_provenance: 'self',
      played_at: null,
      listened_ms: 0,
      in_window: true,
      script: null,
    });
  });
});

describe('[§2.13] what reaches devices', () => {
  test('the sweep keeps the last 30 days of briefs on devices, and moving the window is no change of the brief', async () => {
    const now = new Date('2027-01-31T03:30:00.000Z');
    const dateOf = (days: number) =>
      new Date(now.getTime() - days * DAY_MS).toISOString().slice(0, 10);
    const [recent, edge, old] = [fresh(), fresh(), fresh()];
    const stamp = new Date('2027-01-01T00:00:00.000Z');
    for (const [id, age] of [
      // The day 30 days back is still in: the window compares the day, not the time of the sweep.
      [recent, 29],
      [edge, 30],
      [old, 31],
    ] as const) {
      await db
        .insert(briefs)
        .values(brief({ id, tenant_id: B, user_id: HASSAN, date: dateOf(age), updated_at: stamp }));
    }
    await sweepWindows(ops, { now });
    const rows = await db
      .select({ id: briefs.id, in_window: briefs.in_window, updated_at: briefs.updated_at })
      .from(briefs)
      .where(eq(briefs.tenant_id, B));
    expect(Object.fromEntries(rows.map(({ id, in_window }) => [id, in_window]))).toEqual({
      [recent]: true,
      [edge]: true,
      [old]: false,
    });
    expect(rows.every(({ updated_at }) => updated_at.getTime() === stamp.getTime())).toBe(true);
  });

  test('any other change of a brief moves updated_at, so PowerSync sends it again', async () => {
    const row = brief({ updated_at: new Date('2027-01-01T00:00:00.000Z') });
    await db.insert(briefs).values(row);
    await db.update(briefs).set({ status: 'text_only' }).where(eq(briefs.id, row.id));
    const [after] = await db
      .select({ updated_at: briefs.updated_at })
      .from(briefs)
      .where(eq(briefs.id, row.id));
    expect(after?.updated_at.getTime()).toBeGreaterThan(Date.parse('2027-01-01T00:00:00.000Z'));
  });
});

describe('[F5.2] brief.markPlayed on Postgres', () => {
  const session = { tenantId: A, userId: MONA };
  const origin: CommandOrigin = {
    source: 'ui',
    actor: { kind: 'user', user_id: MONA, device_id: testId(40) },
  };
  const markPlayed = (
    args: { id: string; listened_ms: number },
    now: string,
    issuedAt?: string,
    who = session,
  ) =>
    app.withTenant(who, (tx) =>
      runCommand(tx, markBriefPlayed, args, {
        session: who,
        origin: { ...origin, actor: { ...origin.actor, user_id: who.userId } },
        now: new Date(now),
        issuedAt: issuedAt === undefined ? undefined : new Date(issuedAt),
        newId: fresh,
      }),
    );
  const stateOf = async (id: string) => {
    const [row] = await db
      .select({ played_at: briefs.played_at, listened_ms: briefs.listened_ms })
      .from(briefs)
      .where(eq(briefs.id, id));
    return row;
  };

  test('records the earliest play and the furthest position, with its history', async () => {
    const row = brief();
    await db.insert(briefs).values(row);
    await markPlayed({ id: row.id, listened_ms: 60_000 }, '2026-12-29T09:00:00.000Z');
    // The phone heard it in the car an hour earlier; its upload arrives now.
    await markPlayed(
      { id: row.id, listened_ms: 20_000 },
      '2026-12-29T09:30:00.000Z',
      '2026-12-29T08:00:00.000Z',
    );
    expect(await stateOf(row.id)).toEqual({
      played_at: new Date('2026-12-29T08:00:00.000Z'),
      listened_ms: 60_000,
    });
    const history = await db
      .select({ command: action_log.command, after: action_log.after })
      .from(action_log)
      .where(eq(action_log.entity_id, row.id))
      .orderBy(action_log.seq);
    expect(history).toEqual([
      {
        command: 'brief.markPlayed',
        after: { played_at: '2026-12-29T09:00:00.000Z', listened_ms: 60_000 },
      },
      { command: 'brief.markPlayed', after: { played_at: '2026-12-29T08:00:00.000Z' } },
    ]);
  });

  test("another user's brief is not found, also in the same tenant, and stays unplayed", async () => {
    const theirs = brief({ user_id: SARA });
    await db.insert(briefs).values(theirs);
    await expect(
      markPlayed({ id: theirs.id, listened_ms: 1 }, '2026-12-29T09:00:00.000Z'),
    ).rejects.toMatchObject({ code: 'E_NOT_FOUND' });
    expect(await stateOf(theirs.id)).toEqual({ played_at: null, listened_ms: 0 });
  });

  test('the brief of another tenant is not even visible', async () => {
    const theirs = brief({ tenant_id: B, user_id: HASSAN });
    await db.insert(briefs).values(theirs);
    await expect(
      markPlayed({ id: theirs.id, listened_ms: 1 }, '2026-12-29T09:00:00.000Z'),
    ).rejects.toMatchObject({ code: 'E_NOT_FOUND' });
    const seen = await app.withTenant(session, (tx) =>
      tx.select({ id: briefs.id }).from(briefs).where(eq(briefs.id, theirs.id)),
    );
    expect(seen).toEqual([]);
    const count = await app.withTenant(session, (tx) =>
      tx.execute(sql`SELECT count(*)::int AS n FROM briefs WHERE tenant_id <> ${A}`),
    );
    expect(count.rows).toEqual([{ n: 0 }]);
  });
});
