// SPDX-License-Identifier: AGPL-3.0-only
// The client-table checklist of SPIKE-01 (02-architecture §3.4.2) on PowerSync's own SQLite: synced tables are views,
// so the `Repo` cannot lean on database rules, and local indexes such as FTS5 need real tables of their own.
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { openDevice, type TestDevice } from './test/device.js';

let device: TestDevice;

beforeEach(async () => {
  device = await openDevice();
});
afterEach(() => device.close());

describe('[SPIKE-01] PowerSync views (02-architecture §3.4.2)', () => {
  test('synced, upload-only and local-only tables are all views', async () => {
    const tables = await device.db.getAll<{ name: string; type: string }>(
      `SELECT name, type FROM sqlite_master
       WHERE name IN ('workspaces', 'client_commands', 'local_rejected_commands') ORDER BY name`,
    );
    expect(tables).toEqual([
      { name: 'client_commands', type: 'view' },
      { name: 'local_rejected_commands', type: 'view' },
      { name: 'workspaces', type: 'view' },
    ]);
  });

  test('a view takes no upsert, no unique index and no AFTER trigger: the Repo selects, then writes', async () => {
    const refused = (sql: string) => device.db.execute(sql).then(() => 'accepted', String);
    expect(
      await refused(
        "INSERT INTO workspaces (id, name) VALUES ('a', 'x') ON CONFLICT (id) DO NOTHING",
      ),
    ).toMatch(/cannot UPSERT a view/);
    expect(await refused('CREATE UNIQUE INDEX workspaces_name ON workspaces (name)')).toMatch(
      /views may not be indexed/,
    );
    expect(
      await refused('CREATE TRIGGER after_insert AFTER INSERT ON workspaces BEGIN SELECT 1; END'),
    ).toMatch(/cannot create AFTER trigger on view/);
  });

  test('a real table with an FTS5 index lives next to the views, for offline search (T3.5-20)', async () => {
    await device.db.execute(
      'CREATE TABLE local_search (entity_id TEXT PRIMARY KEY, norm_text TEXT)',
    );
    await device.db.execute(
      'CREATE VIRTUAL TABLE local_search_fts USING fts5(norm_text, content=local_search)',
    );
    await device.db.execute("INSERT INTO local_search VALUES ('1', 'كلم المورد بكرة')");
    await device.db.execute("INSERT INTO local_search_fts (local_search_fts) VALUES ('rebuild')");
    const [found] = await device.db.getAll<{ n: number }>(
      "SELECT count(*) AS n FROM local_search_fts WHERE local_search_fts MATCH 'المورد'",
    );
    expect(found?.n).toBe(1);
  });
});
