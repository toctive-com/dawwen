// SPDX-License-Identifier: AGPL-3.0-only
// The server side of the capture commands (T1.2-07): a typed capture is stored and sent to the pipeline in the
// transaction of its command, once; a lost recording fails the capture and tells the owner once (§3.4 rule 12).
import {
  type AnyCommand,
  captureRequestId,
  createCapture,
  createWorkspace,
  reportAudioMissing,
} from '@dawwen/core';
import { CONTAINER_STOP_MS, testId } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { createDatabase, type Database, type Transaction } from '../database.js';
import { CAPTURE_PROCESS, createJobSender, type JobQueue } from '../jobs.js';
import { migrate } from '../migrate.js';
import {
  capture_requests,
  captures,
  devices,
  notifications,
  tenants,
  users,
} from '../schema/index.js';
import { type CommandOrigin, runCommand } from './run.js';

const [A, B] = [testId(1), testId(2)];
const session = { tenantId: A, userId: testId(11) };
const other = { tenantId: B, userId: testId(12) };
const device = testId(31);
const now = new Date('2026-12-29T09:15:00.000Z');
const recordedAt = '2026-12-29T09:14:58.000Z';

let postgres: TestPostgres;
let owner: pg.Client;
let db: Database;
let sender: JobQueue & { stop: () => Promise<void> };
let count = 1000;
const newId = () => testId(count++);

beforeAll(async () => {
  postgres = await startPostgres();
  const { ownerUrl, appUrl } = await postgres.createDatabase();
  await migrate(ownerUrl);
  owner = new pg.Client({ connectionString: ownerUrl });
  await owner.connect();
  for (const { tenantId, userId } of [session, other]) {
    await owner.query(`SELECT set_config('app.tenant_id', $1, false)`, [tenantId]);
    const all = drizzle(owner);
    await all.insert(tenants).values({ id: tenantId, name: 'x' });
    await all.insert(users).values({
      id: userId,
      tenant_id: tenantId,
      locale: 'ar',
      timezone: 'Africa/Cairo',
      email: 'a@example.com',
      display_name: 'x',
      role: 'owner',
    });
  }
  await owner.query(`SELECT set_config('app.tenant_id', $1, false)`, [A]);
  await drizzle(owner).insert(devices).values({
    id: device,
    tenant_id: A,
    user_id: session.userId,
    platform: 'android',
    form_factor: 'phone',
    locale: 'ar',
  });
  db = createDatabase(appUrl, { max: 4, onError: () => undefined });
  // As the API does: `dawwen_app`, its own small pool, the jobs through the command's transaction.
  sender = createJobSender({ connectionString: appUrl, onError: () => undefined });
}, 120_000);
afterAll(async () => {
  await sender.stop();
  await db.close();
  await owner.end();
  await postgres.stop();
}, CONTAINER_STOP_MS);

/** As an upload of the device runs it (`applyUpload`): a new command id each time. */
const originOf = (scope = session): CommandOrigin => ({
  source: 'ui',
  actor: { kind: 'user', user_id: scope.userId, ...(scope === session && { device_id: device }) },
  ref: { command_id: newId() },
});

const run = (
  tx: Transaction,
  command: AnyCommand,
  args: unknown,
  // `null`: no job queue, as a caller that forgot to wire it.
  {
    scope = session,
    jobs = sender,
    origin = originOf(scope),
  }: { scope?: typeof session; jobs?: JobQueue | null; origin?: CommandOrigin } = {},
) => runCommand(tx, command, args, { session: scope, origin, now, newId, jobs: jobs ?? undefined });

const inTenant = <T>(work: (tx: Transaction) => Promise<T>, scope = session) =>
  db.withTenant(scope, work);

const captureOf = async (id: string, scope = session) =>
  inTenant(async (tx) => (await tx.select().from(captures).where(eq(captures.id, id)))[0], scope);

/** The jobs of a capture, as the worker would fetch them. */
async function jobsOf(captureId: string) {
  const { rows } = await owner.query<{ data: unknown; singleton_key: string; state: string }>(
    `SELECT data, singleton_key, state FROM pgboss.job WHERE name = $1 AND data->>'capture_id' = $2`,
    [CAPTURE_PROCESS, captureId],
  );
  return rows;
}

const typed = (id: string, more: Record<string, unknown> = {}) => ({
  id,
  source: 'app_text',
  kind: 'text',
  recorded_at: recordedAt,
  raw_text: 'ana lazem a3mel follow up m3 7assan #مورّدين !1',
  ...more,
});
const recording = (id: string) => ({
  id,
  source: 'app_voice',
  kind: 'audio',
  recorded_at: recordedAt,
  duration_ms: 4200,
  audio_mime: 'audio/mp4',
});

describe('capture.create', () => {
  test('stores a typed capture and sends capture.process in the same transaction', async () => {
    const id = newId();
    await inTenant((tx) => run(tx, createCapture, typed(id)));
    expect(await captureOf(id)).toMatchObject({
      user_id: session.userId,
      device_id: device,
      upload_state: 'stored',
      processing_state: 'pending',
      provenance: 'self',
      raw_text: 'ana lazem a3mel follow up m3 7assan #مورّدين !1',
    });
    expect(await jobsOf(id)).toEqual([
      { data: { tenant_id: A, capture_id: id }, singleton_key: id, state: 'created' },
    ]);
  });

  test('a retry of the same capture with a new command id sends no second job', async () => {
    const id = newId();
    await inTenant((tx) => run(tx, createCapture, typed(id)));
    const group = await inTenant((tx) => run(tx, createCapture, typed(id)));
    expect(group).toBeUndefined();
    // Even a merge that changes a client column leaves the stored state and the one job.
    await inTenant((tx) => run(tx, createCapture, typed(id, { locale_hint: 'en' })));
    expect(await captureOf(id)).toMatchObject({ upload_state: 'stored', locale_hint: 'en' });
    expect(await jobsOf(id)).toHaveLength(1);
  });

  test('a rollback leaves neither the capture nor its job', async () => {
    const id = newId();
    const failed = inTenant(async (tx) => {
      await run(tx, createCapture, typed(id));
      expect(await jobsOf(id)).toEqual([]); // not visible outside before the commit
      throw new Error('the upload failed after the command');
    });
    await expect(failed).rejects.toThrow('the upload failed after the command');
    expect(await captureOf(id)).toBeUndefined();
    expect(await jobsOf(id)).toEqual([]);
  });

  test('a recording waits for its audio: pending, no job', async () => {
    const id = newId();
    await inTenant((tx) => run(tx, createCapture, recording(id)));
    expect(await captureOf(id)).toMatchObject({ upload_state: 'pending', provenance: 'self' });
    expect(await jobsOf(id)).toEqual([]);
  });

  test.each([
    [
      'external',
      { raw_text: undefined, parts: [{ ix: 0, role: 'external', text: 'ابعت الفاتورة' }] },
    ],
    ['mixed', { parts: [{ ix: 0, role: 'external', text: 'ابعت الفاتورة' }] }],
  ])('derives the provenance %s from the parts', async (provenance, more) => {
    const id = newId();
    await inTenant((tx) => run(tx, createCapture, typed(id, more)));
    expect(await captureOf(id)).toMatchObject({ provenance, upload_state: 'stored' });
  });

  test('without a job queue a typed capture fails, and nothing stays', async () => {
    const id = newId();
    await expect(
      inTenant((tx) => run(tx, createCapture, typed(id), { jobs: null })),
    ).rejects.toThrow(`${CAPTURE_PROCESS} needs a job queue`);
    expect(await captureOf(id)).toBeUndefined();
  });

  test('another tenant cannot merge into the capture, nor see it', async () => {
    const id = newId();
    await inTenant((tx) => run(tx, createCapture, typed(id)));
    // Ids are global: the row exists, but not for tenant B, whose insert meets the primary key.
    await expect(
      inTenant((tx) => run(tx, createCapture, typed(id), { scope: other }), other),
    ).rejects.toThrow();
    expect(await captureOf(id, other)).toBeUndefined();
    expect(await captureOf(id)).toMatchObject({ user_id: session.userId });
  });
});

describe('capture.reportAudioMissing [F1.2-AC7]', () => {
  const requestOf = async (captureId: string) =>
    inTenant(
      async (tx) =>
        (
          await tx
            .select()
            .from(capture_requests)
            .where(eq(capture_requests.id, captureRequestId(A, captureId, 'audio_missing')))
        )[0],
    );
  const noticesOf = (captureId: string) =>
    inTenant((tx) =>
      tx
        .select()
        .from(notifications)
        .where(eq(notifications.dedupe_key, `capture_audio_missing:${captureId}`)),
    );

  test('fails a capture whose audio never arrived, and tells the owner once', async () => {
    const id = newId();
    await inTenant((tx) => run(tx, createCapture, recording(id)));
    const origin = originOf();
    await inTenant((tx) => run(tx, reportAudioMissing, { capture_id: id }, { origin }));
    expect(await captureOf(id)).toMatchObject({
      upload_state: 'failed',
      failure_stage: 'upload',
      failure_code: 'E_AUDIO_MISSING',
    });
    expect(await requestOf(id)).toMatchObject({
      kind: 'audio_missing',
      status: 'applied',
      user_id: session.userId,
      command_id: origin.ref?.['command_id'],
    });
    await inTenant((tx) => run(tx, reportAudioMissing, { capture_id: id }));
    const notices = await noticesOf(id);
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatchObject({
      user_id: session.userId,
      kind: 'capture_audio_missing',
      status: 'queued',
      related_entity: { type: 'capture', id },
    });
    expect(await jobsOf(id)).toEqual([]);
  });

  test('is a no-op when the server holds the audio', async () => {
    const id = newId();
    await inTenant((tx) => run(tx, createCapture, typed(id)));
    await inTenant((tx) => run(tx, reportAudioMissing, { capture_id: id }));
    expect(await captureOf(id)).toMatchObject({ upload_state: 'stored', failure_code: null });
    expect(await requestOf(id)).toMatchObject({ status: 'rejected' });
    expect(await noticesOf(id)).toEqual([]);
  });

  test('cannot name a capture of another tenant', async () => {
    const id = newId();
    await inTenant((tx) => run(tx, createCapture, recording(id)));
    await expect(
      inTenant((tx) => run(tx, reportAudioMissing, { capture_id: id }, { scope: other }), other),
    ).rejects.toMatchObject({ code: 'E_NOT_FOUND' });
    expect(await captureOf(id)).toMatchObject({ upload_state: 'pending' });
  });
});

describe('the table', () => {
  test('a failure code goes with a failed upload or a run that ended [F2.1]', async () => {
    const id = newId();
    await inTenant((tx) => run(tx, createCapture, typed(id)));
    const set = (patch: Partial<typeof captures.$inferInsert>) =>
      inTenant((tx) => tx.update(captures).set(patch).where(eq(captures.id, id)));
    await expect(set({ failure_code: 'E_STT_FAILED' })).rejects.toMatchObject({
      code: '23514',
      constraint: 'captures_failure_check',
    });
    // A partial transcript goes to review with its code (`CAPTURE_FAILURES`).
    await expect(
      set({ processing_state: 'needs_review', failure_code: 'E_STT_PARTIAL' }),
    ).resolves.toBeDefined();
  });

  test('upload_state never goes back from stored', async () => {
    const id = newId();
    await inTenant((tx) => run(tx, createCapture, typed(id)));
    await expect(
      inTenant((tx) =>
        tx.update(captures).set({ upload_state: 'pending' }).where(eq(captures.id, id)),
      ),
    ).rejects.toMatchObject({ code: '23514', constraint: 'captures_upload_state_check' });
  });

  test('a request and an item name a capture of their tenant [02 §2.14.3]', async () => {
    const id = newId();
    await inTenant((tx) => run(tx, createCapture, recording(id)));
    const unknown = newId();
    // Ids of rows that do not exist, so only the foreign key can refuse them.
    const request = (capture_id: string) =>
      inTenant((tx) =>
        tx.insert(capture_requests).values({
          id: newId(),
          tenant_id: A,
          user_id: session.userId,
          capture_id,
          kind: 'needs_review',
          command_id: newId(),
        }),
      );
    await expect(request(id)).resolves.toBeDefined();
    await expect(request(unknown)).rejects.toMatchObject({
      code: '23503',
      constraint: 'capture_requests_capture_fk',
    });
    const workspace = newId();
    await inTenant((tx) =>
      run(tx, createWorkspace, { id: workspace, name: 'المحل', sort_key: 'a0' }),
    );
    await owner.query(`SELECT set_config('app.tenant_id', $1, false)`, [A]);
    const item = (source_capture_id: string) =>
      owner.query(
        `INSERT INTO items (id, tenant_id, workspace_id, type, status, title, sort_key, created_by, source_capture_id)
         VALUES ($1, $2, $3, 'task', 'todo', 'كلم المحاسب', 'a0', $4, $5)`,
        [
          newId(),
          A,
          workspace,
          JSON.stringify({ kind: 'user', user_id: session.userId }),
          source_capture_id,
        ],
      );
    await expect(item(id)).resolves.toBeDefined();
    await expect(item(unknown)).rejects.toMatchObject({
      code: '23503',
      constraint: 'items_source_capture_fk',
    });
  });

  test('a filed capture leaves devices after 90 days; one not filed stays', async () => {
    const [filed, waiting] = [newId(), newId()];
    await inTenant(async (tx) => {
      await run(tx, createCapture, typed(filed));
      await run(tx, createCapture, typed(waiting));
      await tx.update(captures).set({ processing_state: 'filed' }).where(eq(captures.id, filed));
    });
    expect(await captureOf(filed)).toMatchObject({ window_at: new Date(recordedAt) });
    expect(await captureOf(waiting)).toMatchObject({ window_at: null });
  });
});
