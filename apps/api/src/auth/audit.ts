// SPDX-License-Identifier: AGPL-3.0-only
// The security trail (02-architecture §2.2, §4.2). Success events go in the transaction of the action; failures in their
// own, so that a refused request still leaves a record.
import type { securityEventKindSchema } from '@dawwen/core';
import { schema, type Transaction } from '@dawwen/db';
import type { z } from 'zod';
import { newId } from './secrets.js';

export interface SecurityEvent {
  kind: z.infer<typeof securityEventKindSchema>;
  outcome: 'success' | 'failure' | 'blocked';
  userId?: string;
  deviceId?: string;
  ipHash?: Buffer;
  userAgent?: string | undefined;
  /** Ids, codes and counts. Never content, tokens, addresses or full numbers. */
  detail?: Record<string, string | number | boolean | null>;
}

/** The user agent is cut, because a client chooses it and could fill the trail with it. */
const USER_AGENT_LENGTH = 200;

export async function recordEvent(
  tx: Transaction,
  tenantId: string,
  at: Date,
  { kind, outcome, userId, deviceId, ipHash, userAgent, detail = {} }: SecurityEvent,
): Promise<void> {
  await tx.insert(schema.security_events).values({
    id: newId(),
    tenant_id: tenantId,
    kind,
    outcome,
    user_id: userId ?? null,
    device_id: deviceId ?? null,
    ip_hash: ipHash ?? null,
    user_agent: userAgent?.slice(0, USER_AGENT_LENGTH) ?? null,
    detail,
    at,
  });
}
