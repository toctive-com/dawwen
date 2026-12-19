// SPDX-License-Identifier: AGPL-3.0-only
import type { QueueState } from '@dawwen/observability';
import type { PgBoss } from 'pg-boss';

// pg-boss can record the age of the oldest job itself, but then needs the right to create tables (§9.2).
// The queues of pg-boss's own work start with two underscores.
const QUEUES = `
  SELECT q.name, count(j.id) FILTER (WHERE j.state < 'active')::int AS ready,
    count(j.id) FILTER (WHERE j.state = 'active')::int AS active,
    coalesce(extract(epoch FROM now() - min(j.start_after) FILTER (WHERE j.state < 'active')), 0)::float8
      AS oldest_seconds
  FROM pgboss.queue q
  LEFT JOIN pgboss.job j ON j.name = q.name AND (j.state = 'active'
    OR (j.state < 'active' AND NOT j.blocked AND j.start_after <= now()))
  WHERE q.name NOT LIKE '\\_\\_%'
  GROUP BY q.name`;

/** Every worker measures the same queues, so a dashboard takes the maximum and not the sum. */
export async function readQueues(boss: Pick<PgBoss, 'getDb'>): Promise<QueueState[]> {
  const { rows } = await boss.getDb().executeSql(QUEUES);
  return rows as QueueState[];
}
