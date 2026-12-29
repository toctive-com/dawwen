// SPDX-License-Identifier: AGPL-3.0-only
// What "the stack works" means for a scenario, each asked from inside the stack: the API answers and reaches
// Postgres, the worker takes and finishes a job, PowerSync replicates, Postgres takes writes, the object store answers.
import { literal, type Stack } from './stack.ts';
import type { Clock } from './wait.ts';

/** The database of the chaos marks, next to the product's own; WAL and backups cover both alike. */
export const MARKS_DB = 'chaos';

/** A real job of the worker (apps/worker/src/nightly.ts): its first query reads `tenants`. */
export const PROBE_JOB = 'sync.window_sweep';

/** How long one request inside the stack may take: a service that hangs is a failed probe, not a stuck run. */
export const FETCH_TIMEOUT_MS = 5000;
/** How long one probe may take, `docker exec` included; well under every budget that waits for it. */
export const PROBE_TIMEOUT_MS = 15_000;
const BOUNDED = { timeoutMs: PROBE_TIMEOUT_MS };

/** A script for `node -e` that prints the status of one request, or `error <reason>`. */
export const fetchIn = (url: string, method = 'GET') =>
  `fetch(${JSON.stringify(url)}, { method: ${JSON.stringify(method)}, ` +
  `signal: AbortSignal.timeout(${FETCH_TIMEOUT_MS}) })` +
  `.then((r) => { console.log(r.status); }, (e) => { console.log('error ' + e.message); })`;

/** `GET /healthz` of the API: the process answers. It does not touch the database. */
export function apiAlive(stack: Stack): boolean {
  const result = stack.tryExec(
    'api',
    ['/nodejs/bin/node', '-e', fetchIn('http://127.0.0.1:8080/healthz')],
    BOUNDED,
  );
  return result.status === 0 && result.stdout.trim() === '200';
}

/**
 * The cheapest request of the API that writes to Postgres without an account: a passkey challenge. It allows 20 a
 * minute per address (apps/api/src/auth/passkeys.ts), so calls are spaced by at least 3.5 s.
 */
export class ApiProbe {
  private last = -Infinity;

  constructor(
    private readonly stack: Stack,
    private readonly clock: Clock,
  ) {}

  static readonly SPACING_MS = 3500;

  async serves(): Promise<boolean> {
    const wait = this.last + ApiProbe.SPACING_MS - this.clock.now();
    if (wait > 0) await this.clock.sleep(wait);
    this.last = this.clock.now();
    const result = this.stack.tryExec(
      'api',
      [
        '/nodejs/bin/node',
        '-e',
        fetchIn('http://127.0.0.1:8080/v1/auth/passkey/authenticate/options', 'POST'),
      ],
      BOUNDED,
    );
    return result.status === 0 && result.stdout.trim() === '200';
  }
}

/** Creates the database and table of the marks once. */
export function prepareMarks(stack: Stack): void {
  if (stack.value(`SELECT 1 FROM pg_database WHERE datname = ${literal(MARKS_DB)}`) !== '1') {
    stack.sql(`CREATE DATABASE ${MARKS_DB}`);
  }
  stack.sql(
    `CREATE TABLE IF NOT EXISTS marks (
       id bigserial PRIMARY KEY, tag text NOT NULL, at timestamptz NOT NULL DEFAULT clock_timestamp(), pad text)`,
    MARKS_DB,
  );
}

/** Writes a committed row and returns its id; throws when Postgres does not take it. */
export function writeMark(stack: Stack, tag: string, padBytes = 0): string {
  const pad = padBytes > 0 ? `repeat('x', ${padBytes})` : 'NULL';
  return stack.value(
    `INSERT INTO marks (tag, pad) VALUES (${literal(tag)}, ${pad}) RETURNING id`,
    MARKS_DB,
  );
}

export function tryWriteMark(stack: Stack, tag: string): boolean {
  try {
    return writeMark(stack, tag) !== '';
  } catch {
    return false;
  }
}

export function countMarks(stack: Stack, tag: string): number {
  return Number(stack.value(`SELECT count(*) FROM marks WHERE tag = ${literal(tag)}`, MARKS_DB));
}

/**
 * Puts a job on the worker's queue as `boss.send` would, with the queue's own policy and retries, and returns its id.
 * `expireSeconds` short: a job whose worker died is given up and retried soon (pg-boss checks every minute).
 */
export function enqueueJob(stack: Stack, options: { expireSeconds?: number } = {}): string {
  const { expireSeconds = 900 } = options;
  return stack.value(`
    INSERT INTO pgboss.job (name, data, policy, retry_limit, retry_delay, retry_backoff, expire_seconds, dead_letter)
    SELECT name, '{}'::jsonb, policy, 2, 1, false, ${expireSeconds}, dead_letter
      FROM pgboss.queue WHERE name = ${literal(PROBE_JOB)}
    RETURNING id`);
}

export interface JobState {
  state: string;
  retries: number;
}

export function jobState(stack: Stack, id: string): JobState | undefined {
  const row = stack.value(
    `SELECT state || '|' || retry_count FROM pgboss.job WHERE id = ${literal(id)}`,
  );
  if (row === '') return undefined;
  const [state = '', retries = '0'] = row.split('|');
  return { state, retries: Number(retries) };
}

/** The worker takes a fresh job and finishes it. */
export function workerFinished(stack: Stack, id: string): boolean {
  return jobState(stack, id)?.state === 'completed';
}

/** PowerSync answers and its replication slot streams again. */
export function powersyncReplicates(stack: Stack): boolean {
  const alive = stack.tryExec(
    'powersync',
    ['node', '-e', fetchIn('http://127.0.0.1:8080/probes/liveness')],
    BOUNDED,
  );
  if (alive.status !== 0 || alive.stdout.trim() !== '200') return false;
  return (
    stack.value(
      `SELECT count(*) FILTER (WHERE active) FROM pg_replication_slots WHERE slot_type = 'logical'`,
    ) !== '0'
  );
}

/**
 * The S3 API of the object store answers (any HTTP answer; without a signature it is 403). False also when the probe
 * could not run at all; `s3` tells the two apart.
 */
export function objectStoreAnswers(stack: Stack): boolean {
  const result = stack.tryExec(
    'api',
    ['/nodejs/bin/node', '-e', fetchIn('http://objectstore:3900/')],
    BOUNDED,
  );
  return result.status === 0 && /^\d{3}$/.test(result.stdout.trim());
}

/** How often each service's container was restarted by Docker: a crash shows as a higher count. */
export function restartCounts(stack: Stack, services: readonly string[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const service of services) {
    const id = stack.container(service);
    const { stdout } = stack.docker('docker', ['inspect', '--format', '{{.RestartCount}}', id]);
    counts[service] = Number(stdout.trim());
  }
  return counts;
}
