// SPDX-License-Identifier: AGPL-3.0-only
import { z } from 'zod';
import type { StoredSession } from './types';

const storedSchema = z.object({
  userId: z.uuid(),
  tenantId: z.uuid(),
  deviceId: z.uuid(),
  refreshToken: z.string().min(1).optional(),
});

/** What a store holds, or `undefined` for anything else: an old format or a damaged entry means signing in again. */
export function parseStored(text: string | null | undefined): StoredSession | undefined {
  if (!text) return undefined;
  try {
    const { refreshToken, ...ids } = storedSchema.parse(JSON.parse(text));
    return refreshToken === undefined ? ids : { ...ids, refreshToken };
  } catch {
    return undefined;
  }
}

export const deviceIdSchema = z.uuid();
