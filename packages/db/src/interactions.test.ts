// SPDX-License-Identifier: AGPL-3.0-only
import { PgDialect } from 'drizzle-orm/pg-core';
import { expect, test } from 'vitest';
import type { Transaction } from './database.js';
import { INTERACTION_SOURCES, latestInteraction, sendPersonInteraction } from './interactions.js';
import { type Job, PERSON_INTERACTION, SENT_QUEUES } from './jobs.js';

const PERSON = '01900000-0000-7000-8000-000000000042';
const dialect = new PgDialect();

test('the latest interaction is the greatest over every source, each bound to the person', () => {
  const { sql, params } = dialect.sqlToQuery(latestInteraction(PERSON));
  expect(sql.startsWith('GREATEST(')).toBe(true);
  // Items only until meetings (F8.4), WhatsApp (F9.4) and calendar (F4.6) add theirs.
  expect(Object.keys(INTERACTION_SOURCES)).toEqual(['items']);
  expect(params).toEqual(Object.keys(INTERACTION_SOURCES).map(() => PERSON));
  // Soft-deleted links and items are no interaction.
  expect(sql).toContain('ip.deleted_at IS NULL AND i.deleted_at IS NULL');
});

test('the job names the tenant and the person, keyed by the person on a stately queue', async () => {
  const sent: Job[] = [];
  const tx = {} as Transaction;
  await sendPersonInteraction(
    tx,
    { send: (_tx, job) => Promise.resolve(void sent.push(job)) },
    'tenant',
    PERSON,
  );
  expect(sent).toEqual([
    {
      name: PERSON_INTERACTION,
      data: { tenant_id: 'tenant', person_id: PERSON },
      singletonKey: PERSON,
    },
  ]);
  // Per key one waiting job: it reads the rows when it starts, so the jobs it absorbs lose nothing.
  expect(SENT_QUEUES[PERSON_INTERACTION]).toEqual({ policy: 'stately' });
});
