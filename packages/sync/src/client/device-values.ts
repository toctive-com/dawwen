// SPDX-License-Identifier: AGPL-3.0-only
// Settings of this device alone (E4 F4.1 Behavior 4, F4.7, F0.9): the local-only key-value table `local_kv`. Never synced and
// never uploaded, so the phone can show "المطعم" while the desktop shows the portfolio. Gone with the database at
// sign-out, like every local table.
import { type ActiveScope, activeScopeSchema, PORTFOLIO_SCOPE } from '@dawwen/core/workspaces';
import { z } from 'zod';
import type { SqlExecutor } from './repo.js';

/** The type of each key of `local_kv`. A key that is not here cannot be read or written. */
interface DeviceValues {
  /** What the views show (F4.1). The default after install is the portfolio. */
  active_scope: ActiveScope;
  /**
   * The time zone this device was last settled in (F0.9 Language & region, T0.9-02). «إنت مسافر؟» is asked only when the
   * device's own zone moves away from it, never because another device changed the owner's zone. Null: not seen yet.
   */
  seen_zone: string | null;
}

export type DeviceKey = keyof DeviceValues;
export type DeviceValue<Key extends DeviceKey> = DeviceValues[Key];

export const DEVICE_VALUES: {
  readonly [Key in DeviceKey]: {
    schema: z.ZodType<DeviceValues[Key]>;
    /** When the key was never written, or holds what another build wrote and this one cannot read. */
    fallback: DeviceValues[Key];
  };
} = {
  active_scope: { schema: activeScopeSchema, fallback: PORTFOLIO_SCOPE },
  seen_zone: { schema: z.string().min(1).max(64).nullable(), fallback: null },
};

/** The value of the stored JSON text, or the fallback of the key. Never throws: a bad row must not break a screen. */
export function parseDeviceValue<Key extends DeviceKey>(
  key: Key,
  text: string | null | undefined,
): DeviceValue<Key> {
  const { schema, fallback } = DEVICE_VALUES[key];
  if (typeof text !== 'string') return fallback;
  try {
    const parsed = schema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : fallback;
  } catch {
    return fallback;
  }
}

export async function readDeviceValue<Key extends DeviceKey>(
  tx: Pick<SqlExecutor, 'getAll'>,
  key: Key,
): Promise<DeviceValue<Key>> {
  const [row] = await tx.getAll<{ value: string }>('SELECT value FROM local_kv WHERE id = ?', [
    key,
  ]);
  return parseDeviceValue(key, row?.value);
}

/** Checks the value against the schema of the key first, so what a later read finds is always valid. */
export async function writeDeviceValue<Key extends DeviceKey>(
  tx: SqlExecutor,
  key: Key,
  value: DeviceValue<Key>,
  now: Date,
): Promise<void> {
  const text = JSON.stringify(DEVICE_VALUES[key].schema.parse(value));
  // A local-only table is a view too: no upsert (§3.4.2).
  await tx.execute('DELETE FROM local_kv WHERE id = ?', [key]);
  await tx.execute('INSERT INTO local_kv (id, value, updated_at) VALUES (?, ?, ?)', [
    key,
    text,
    now.toISOString(),
  ]);
}
