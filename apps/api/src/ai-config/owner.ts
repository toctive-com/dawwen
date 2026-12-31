// SPDX-License-Identifier: AGPL-3.0-only
import type { DeviceSession } from '@dawwen/core';
import { type Database, schema, type Transaction } from '@dawwen/db';
import { eq } from 'drizzle-orm';
import { ApiError } from '../problem/api-error.js';

/** The AI settings are the owner's only (F0.9 Permissions): a member gets 403 for every route. */
export function asOwner<T>(
  db: Database,
  { tenantId, userId }: Pick<DeviceSession, 'tenantId' | 'userId'>,
  work: (tx: Transaction) => Promise<T>,
): Promise<T> {
  return db.withTenant({ tenantId, userId }, async (tx) => {
    const [user] = await tx
      .select({ role: schema.users.role })
      .from(schema.users)
      .where(eq(schema.users.id, userId));
    if (user?.role !== 'owner') throw new ApiError('E_FORBIDDEN');
    return work(tx);
  });
}
