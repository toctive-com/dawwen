// SPDX-License-Identifier: AGPL-3.0-only
import { readSnapshot, seedCatalog, TASKS } from '@dawwen/ai';
import { SYSTEM_TENANT_ID } from '@dawwen/core';
import { createDatabase, type Database, migrate, schema } from '@dawwen/db';
import { createLogger, measure } from '@dawwen/observability';
import { CONTAINER_STOP_MS } from '@dawwen/testing';
import { startPostgres, type TestPostgres } from '@dawwen/testing/postgres';
import { and, eq, isNotNull } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { PgBoss } from 'pg-boss';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { CATALOG_SYNC, CatalogSync } from './catalog-sync.js';

const { takenAt, models } = readSnapshot();
const { primary } = TASKS['extract.items'].chain;
const NOW = new Date(new Date(takenAt).getTime() + 86_400_000);

let output = '';
const log = createLogger({
  service: 'worker',
  level: 'info',
  destination: { write: (line) => void (output += line) },
});
let postgres: TestPostgres;
let ops: Database;
let ownerUrl: string;

beforeAll(async () => {
  postgres = await startPostgres();
  const database = await postgres.createDatabase();
  ownerUrl = database.ownerUrl;
  await migrate(ownerUrl);
  await seedCatalog(ownerUrl);
  ops = createDatabase(database.opsUrl, { max: 2, onError: () => undefined });
}, 120_000);
afterAll(async () => {
  await ops.close();
  await postgres.stop();
}, CONTAINER_STOP_MS);

const deprecatedIds = async () => {
  const owner = drizzle(ownerUrl);
  try {
    const rows = await owner
      .select({ id: schema.ai_model_catalog.model_id })
      .from(schema.ai_model_catalog)
      .where(
        and(
          eq(schema.ai_model_catalog.tenant_id, SYSTEM_TENANT_ID),
          isNotNull(schema.ai_model_catalog.deprecated_at),
        ),
      );
    return rows.map(({ id }) => id);
  } finally {
    await owner.$client.end();
  }
};

test('is scheduled daily in Cairo time as a singleton job with retries, and reports at boot', async () => {
  const gauge = vi.spyOn(measure, 'defaultModelsMissing');
  const boss = {
    createQueue: vi.fn(),
    updateQueue: vi.fn(),
    work: vi.fn(),
    schedule: vi.fn(),
  };
  await new CatalogSync(boss as unknown as PgBoss, ops, log, {
    clock: () => NOW,
  }).onApplicationBootstrap();
  expect(boss.createQueue).toHaveBeenCalledWith(CATALOG_SYNC, { policy: 'singleton' });
  expect(boss.updateQueue).toHaveBeenCalledWith(
    CATALOG_SYNC,
    expect.objectContaining({ retryLimit: 3, deadLetter: 'dead_letters' }),
  );
  expect(boss.schedule).toHaveBeenCalledWith(CATALOG_SYNC, '15 4 * * *', null, {
    tz: 'Africa/Cairo',
  });
  // The seeded snapshot has every default model.
  expect(gauge).toHaveBeenCalledWith([]);
  gauge.mockRestore();
});

test('a sync that loses a default model marks it deprecated and raises the alert of 03-ai §1.6', async () => {
  output = '';
  const gauge = vi.spyOn(measure, 'defaultModelsMissing');
  const fetchModels = () => Promise.resolve(models.filter(({ id }) => id !== primary));
  await new CatalogSync({} as PgBoss, ops, log, { fetchModels, clock: () => NOW }).sync();

  expect(await deprecatedIds()).toEqual([primary]);
  const lines = output
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as Record<string, unknown>);
  expect(lines).toContainEqual(
    expect.objectContaining({
      msg: 'A default model is gone from the catalog',
      task_key: 'extract.items',
      model_id: primary,
      code: 'model_gone',
    }),
  );
  expect(lines).toContainEqual(expect.objectContaining({ msg: 'Model catalog synced' }));
  expect(gauge).toHaveBeenLastCalledWith(
    expect.arrayContaining([{ model_id: primary, code: 'model_gone' }]),
  );
  gauge.mockRestore();
});

test('a complete list brings the model back and raises nothing', async () => {
  output = '';
  const gauge = vi.spyOn(measure, 'defaultModelsMissing');
  const later = new Date(NOW.getTime() + 86_400_000);
  await new CatalogSync({} as PgBoss, ops, log, {
    fetchModels: () => Promise.resolve(models),
    clock: () => later,
  }).sync();
  expect(await deprecatedIds()).toEqual([]);
  expect(output).not.toContain('A default model is gone');
  // The model is back: the gauge goes to 0 and the alert resolves.
  expect(gauge).toHaveBeenLastCalledWith([]);
  gauge.mockRestore();
});

test('an empty list from OpenRouter fails the job, so it is tried again, and changes nothing', async () => {
  const sync = new CatalogSync({} as PgBoss, ops, log, {
    fetchModels: () => Promise.resolve([]),
    clock: () => new Date(NOW.getTime() + 2 * 86_400_000),
  });
  await expect(sync.sync()).rejects.toThrow(/OpenRouter lists 0 models/);
  expect(await deprecatedIds()).toEqual([]);
});
