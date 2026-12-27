// SPDX-License-Identifier: AGPL-3.0-only
// Who gets an account (F0.4 "Sign-up gate"): the owner from the bootstrap command, others only by the sign-up mode.
import { deterministicId, type localeSchema, PERSONAL_WORKSPACE } from '@dawwen/core';
import { NEW_ROW, schema, type Transaction, withNameNorm, writeAliases } from '@dawwen/db';
import { z } from 'zod';
import { type Hasher, newId, sameHash } from './secrets.js';

/** `closed` in production until SaaS (F0.4); `invite` and `open` are tested but never enabled there. */
export const signupModeSchema = z.enum(['closed', 'invite', 'open']);
export type SignupMode = z.infer<typeof signupModeSchema>;

/** A new account lives in Cairo until the user says otherwise (02-architecture §2.2 defaults). */
export const DEFAULT_TIMEZONE = 'Africa/Cairo';

export interface NewAccount {
  email: string;
  locale: z.infer<typeof localeSchema>;
  timezone: string;
}

export interface Account {
  tenantId: string;
  userId: string;
}

/** An IANA zone that this runtime knows, such as `Africa/Cairo`. */
export function isTimeZone(zone: string): boolean {
  if (!/^[A-Za-z]+(?:\/[\w+-]+)+$|^UTC$/.test(zone)) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/**
 * Creates a tenant with its owner, the owner's settings and the Personal workspace (F4.1), inside `withTenant` of the
 * new tenant id. The tenant is never synthetic: only the seed creates those (T0.4-14). `address_gender` stays unset
 * until the user answers (D-101).
 */
export async function createAccount(
  tx: Transaction,
  tenantId: string,
  { email, locale, timezone }: NewAccount,
): Promise<Account> {
  if (!isTimeZone(timezone)) throw new TypeError('timezone is not an IANA time zone');
  const userId = newId();
  // The part before the @ until the user picks a name; neither is shown to anybody else.
  const name = email.slice(0, email.lastIndexOf('@')) || email;
  await tx.insert(schema.tenants).values({
    id: tenantId,
    name,
    default_locale: locale,
    default_timezone: timezone,
  });
  const common = { tenant_id: tenantId, locale, timezone };
  await tx
    .insert(schema.users)
    .values({ ...common, id: userId, email, display_name: name, role: 'owner' });
  await tx.insert(schema.user_settings).values({
    ...common,
    id: deterministicId(tenantId, 'user_settings', userId),
    user_id: userId,
  });
  const personal = { ...PERSONAL_WORKSPACE, id: newId(), tenant_id: tenantId };
  await tx
    .insert(schema.workspaces)
    .values(withNameNorm({ ...personal, created_by: { kind: 'system' } }));
  // So that "خليني في الشخصي" finds it from the first day (F4.1).
  await writeAliases(tx, 'workspaces', personal, NEW_ROW, { tenantId, now: new Date(), newId });
  return { tenantId, userId };
}

/** How long an invite of `admin:invite` can be used. */
export const INVITE_DAYS = 14;

/**
 * An invite is `<expiry in seconds>.<signature>`, signed with `AUTH_HASH_KEY` for one email: nothing is stored, and
 * it cannot be moved to another address.
 */
export function issueInvite(hasher: Hasher, email: string, now: Date, days = INVITE_DAYS): string {
  const expiresAt = Math.floor(now.getTime() / 1000) + days * 86_400;
  return `${expiresAt}.${hasher.invite(email, expiresAt).toString('base64url')}`;
}

export function acceptsInvite(
  hasher: Hasher,
  email: string,
  invite: string | undefined,
  now: Date,
): boolean {
  const match = invite === undefined ? null : /^(\d{1,12})\.([\w-]{43})$/.exec(invite);
  if (!match?.[1] || !match[2]) return false;
  const expiresAt = Number(match[1]);
  if (expiresAt * 1000 <= now.getTime()) return false;
  return sameHash(Buffer.from(match[2], 'base64url'), hasher.invite(email, expiresAt));
}
