// SPDX-License-Identifier: AGPL-3.0-only
import { PORTFOLIO_SCOPE } from '@dawwen/core';
import { testId } from '@dawwen/testing';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { readDeviceValue, writeDeviceValue } from './device-values.js';
import { ACTIVE_SCOPE_QUERY, readActiveScope, scopeFilter, scopeOf } from './scope.js';
import { openDevice, type TestDevice } from './test/device.js';

const [RESTAURANT, FACTORY] = [testId(1), testId(2)];
const now = new Date('2026-12-27T10:00:00.000Z');

let device: TestDevice;

beforeEach(async () => {
  device = await openDevice();
  for (const [id, name] of [
    [RESTAURANT, 'المطعم'],
    [FACTORY, 'المصنع'],
  ] as const) {
    await device.db.execute(
      'INSERT INTO workspaces (id, name, kind, sort_key) VALUES (?, ?, ?, ?)',
      [id, name, 'business', id],
    );
  }
  // Rows that arrive through sync are not uploads: start the tests with an empty queue.
  await device.db.execute('DELETE FROM ps_crud');
});
afterEach(() => device.close());

const choose = (id: string) =>
  device.db.writeTransaction((tx) =>
    writeDeviceValue(tx, 'active_scope', { kind: 'workspace', id }, now),
  );
const scope = () => readActiveScope(device.db);

describe('[F4.1] the active scope of this device', () => {
  test('is the portfolio after install', async () => {
    expect(await scope()).toEqual(PORTFOLIO_SCOPE);
    expect(await readDeviceValue(device.db, 'active_scope')).toEqual(PORTFOLIO_SCOPE);
  });

  test('is the workspace that was chosen, and the latest choice wins', async () => {
    await choose(RESTAURANT);
    await choose(FACTORY);
    expect(await scope()).toEqual({ kind: 'workspace', id: FACTORY });
    const rows = await device.db.getAll('SELECT id, updated_at FROM local_kv');
    expect(rows).toEqual([{ id: 'active_scope', updated_at: now.toISOString() }]);
  });

  test('stays on the device: a choice is no upload', async () => {
    await choose(RESTAURANT);
    await device.db.writeTransaction((tx) =>
      writeDeviceValue(tx, 'active_scope', PORTFOLIO_SCOPE, now),
    );
    expect(await device.db.getAll('SELECT * FROM ps_crud')).toEqual([]);
  });

  test('[F4.1-AC5] falls back to the portfolio while the workspace is archived, and returns after', async () => {
    await choose(RESTAURANT);
    await device.db.execute('UPDATE workspaces SET archived_at = ? WHERE id = ?', [
      now.toISOString(),
      RESTAURANT,
    ]);
    expect(await scope()).toEqual(PORTFOLIO_SCOPE);
    await device.db.execute('UPDATE workspaces SET archived_at = NULL WHERE id = ?', [RESTAURANT]);
    expect(await scope()).toEqual({ kind: 'workspace', id: RESTAURANT });
  });

  test('falls back to the portfolio for a deleted workspace, or one this device does not have', async () => {
    await choose(RESTAURANT);
    await device.db.execute('UPDATE workspaces SET deleted_at = ? WHERE id = ?', [
      now.toISOString(),
      RESTAURANT,
    ]);
    expect(await scope()).toEqual(PORTFOLIO_SCOPE);
    await choose(testId(9));
    expect(await scope()).toEqual(PORTFOLIO_SCOPE);
  });

  test('[F4.1-AC6] follows a workspace that the server merged into its own row', async () => {
    const local = testId(8);
    await choose(local);
    await device.db.execute('INSERT INTO local_id_remap (id, server_id, at) VALUES (?, ?, ?)', [
      local,
      FACTORY,
      now.toISOString(),
    ]);
    expect(await scope()).toEqual({ kind: 'workspace', id: FACTORY });
  });

  test('a stored value that is no scope, or no JSON, reads as the portfolio and breaks nothing', async () => {
    for (const value of [
      '{not json',
      '{"kind":"all"}',
      `{"kind":"workspace","id":"${RESTAURANT}","x":1}`,
    ]) {
      await device.db.execute('DELETE FROM local_kv');
      await device.db.execute(
        "INSERT INTO local_kv (id, value, updated_at) VALUES ('active_scope', ?, ?)",
        [value, now.toISOString()],
      );
      expect(await scope()).toEqual(PORTFOLIO_SCOPE);
    }
  });

  test('a value that is no scope is refused before it is stored', async () => {
    await expect(
      device.db.writeTransaction((tx) =>
        writeDeviceValue(tx, 'active_scope', { kind: 'workspace', id: 'x' }, now),
      ),
    ).rejects.toThrow();
    expect(await device.db.getAll('SELECT * FROM local_kv')).toEqual([]);
  });

  test('screens that watch it are told when the scope, a workspace or a remap changes', async () => {
    const tables = await device.db.resolveTables(ACTIVE_SCOPE_QUERY);
    expect(tables.map((table) => table.replace(/^ps_data(_local)?__/, ''))).toEqual(
      expect.arrayContaining(['local_kv', 'workspaces', 'local_id_remap']),
    );
  });
});

describe('scopeOf', () => {
  test('needs both the stored choice and the live workspace', () => {
    const value = JSON.stringify({ kind: 'workspace', id: RESTAURANT });
    expect(scopeOf(undefined)).toEqual(PORTFOLIO_SCOPE);
    expect(scopeOf({ value, workspace_id: null })).toEqual(PORTFOLIO_SCOPE);
    expect(scopeOf({ value, workspace_id: FACTORY })).toEqual({ kind: 'workspace', id: FACTORY });
    expect(scopeOf({ value: '{"kind":"portfolio"}', workspace_id: FACTORY })).toEqual(
      PORTFOLIO_SCOPE,
    );
  });
});

describe('scopeFilter', () => {
  test('limits a view to the workspace, or to nothing for the portfolio', async () => {
    const names = async (filter: { sql: string; params: string[] }) =>
      (
        await device.db.getAll<{ name: string }>(
          `SELECT name FROM workspaces WHERE ${filter.sql} ORDER BY name`,
          filter.params,
        )
      ).map(({ name }) => name);
    expect(await names(scopeFilter({ kind: 'workspace', id: RESTAURANT }, 'id'))).toEqual([
      'المطعم',
    ]);
    expect(await names(scopeFilter(PORTFOLIO_SCOPE, 'id'))).toEqual(['المصنع', 'المطعم']);
    expect(scopeFilter({ kind: 'workspace', id: RESTAURANT })).toEqual({
      sql: 'workspace_id = ?',
      params: [RESTAURANT],
    });
  });

  test('takes a column name only', () => {
    for (const column of ['workspace_id; DROP TABLE x', '1 OR 1', '"id"', '']) {
      expect(() => scopeFilter(PORTFOLIO_SCOPE, column)).toThrow(TypeError);
    }
    expect(scopeFilter(PORTFOLIO_SCOPE, 'items.workspace_id')).toEqual({ sql: '1', params: [] });
  });
});
