// SPDX-License-Identifier: AGPL-3.0-only
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';
import { parse } from 'yaml';
import { ALERT_THRESHOLDS, fill, MISSING_WAL, parseSize } from './archive.ts';
import { BACKUP_BUCKET } from './objects.ts';
import { allowedOvershoot, FAILURES, SERVER_RESTART } from './scenarios/archive-outage.ts';

const MB = 1024 ** 2;
const read = (path: string) => readFileSync(resolve(import.meta.dirname, '../../..', path), 'utf8');

describe('the archive queue of the B2 outage (F0.6 AC 11, 02 §8.2)', () => {
  test('reads sizes as pgBackRest writes them, in powers of 1024', () => {
    expect(parseSize('8GB')).toBe(8 * 1024 ** 3);
    expect(parseSize('128MB')).toBe(128 * MB);
    expect(parseSize('512kb')).toBe(512 * 1024);
    expect(parseSize('42')).toBe(42);
    expect(() => parseSize('64MiB')).toThrow(/Not a pgBackRest size/);
  });

  test('the fill of the queue is what the alerts compare', () => {
    expect(fill({ bytes: 32 * MB, max: 128 * MB })).toBe(0.25);
    expect(fill({ bytes: 1, max: 0 })).toBe(0);
  });

  test('the thresholds are those of ArchiveQueueFilling and ArchiveQueueCritical', () => {
    const rules = read('infra/alerts/backups.rules.yaml');
    expect(rules).toMatch(/dawwen_backup_archive_queue_max_bytes\s*>=\s*0\.25/);
    expect(rules).toMatch(/dawwen_backup_archive_queue_max_bytes >= 0\.50/);
    expect(ALERT_THRESHOLDS).toEqual([0.25, 0.5]);
  });

  test('the queue may overshoot by what Postgres ends while one push waits for B2', () => {
    expect(allowedOvershoot(5000, 1500, 16 * MB)).toBe(5 * 16 * MB);
    expect(allowedOvershoot(60_000, 60_000, 16 * MB)).toBe(2 * 16 * MB);
  });

  test('a restore inside the gap counts as refused only for missing WAL', () => {
    expect(
      MISSING_WAL.test('FATAL:  recovery ended before configured recovery target was reached'),
    ).toBe(true);
    expect(MISSING_WAL.test('pg_ctl: server did not start in time')).toBe(false);
    expect(MISSING_WAL.test('could not create directory "/tmp/x": No space left on device')).toBe(
      false,
    );
  });

  test('recognises a restart of every backend in the log of Postgres', () => {
    expect(SERVER_RESTART.test('LOG:  server process (PID 287) exited with exit code 103')).toBe(
      true,
    );
    expect(SERVER_RESTART.test('LOG:  all server processes terminated; reinitializing')).toBe(true);
    expect(SERVER_RESTART.test('LOG:  archive command failed with exit code 103')).toBe(false);
  });

  test('three separate cases, as AC 11 asks', () => {
    expect(FAILURES.map(({ name }) => name)).toEqual([
      'B2 unreachable',
      'the B2 key expired',
      'the B2 key lost the bucket from its scope',
    ]);
  });

  test('the stand-in of B2 is the bucket and key that pgBackRest gets, and its bound is scaled down', () => {
    const chaos = parse(read('infra/compose/compose.chaos.yml')) as {
      services: { postgres: { environment: Record<string, string> } };
    };
    const env = chaos.services.postgres.environment;
    expect(env.PGBACKREST_REPO1_S3_BUCKET).toBe(BACKUP_BUCKET.bucket);
    expect(env.PGBACKREST_REPO1_S3_KEY).toBe(BACKUP_BUCKET.accessKeyId);
    expect(env.PGBACKREST_REPO1_S3_KEY_SECRET).toBe(BACKUP_BUCKET.secretAccessKey);
    // The production bound stays in pgbackrest.conf; only the chaos stack scales it down.
    expect(read('infra/postgres/image/pgbackrest.conf')).toMatch(/^archive-push-queue-max=8GB$/m);
    expect(parseSize(env.PGBACKREST_ARCHIVE_PUSH_QUEUE_MAX ?? '')).toBeLessThan(parseSize('8GB'));
  });

  test('Postgres is not process 1 of its container, so a failed push cannot restart it (D-111)', () => {
    const compose = parse(read('infra/compose/docker-compose.yml')) as {
      services: { postgres: { init?: boolean } };
    };
    expect(compose.services.postgres.init).toBe(true);
  });
});
