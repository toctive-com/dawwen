// SPDX-License-Identifier: AGPL-3.0-only
// When the app lock engages (F0.4 "App lock", D-045). Pure: the controller and the tests give it the clock.
import { z } from 'zod';

/** The timeouts the owner can choose, in minutes; `0` locks as soon as the app leaves the screen. */
export const LOCK_AFTER_CHOICES = [0, 1, 5, 15] as const;
export type LockAfter = (typeof LOCK_AFTER_CHOICES)[number];

/** What the lock does on one device: a timeout, or off. */
export type LockChoice = LockAfter | 'off';

/** `user_settings.security_prefs` as far as the lock reads it (02 §2.14.2). */
export interface SyncedLock {
  app_lock: boolean;
  app_lock_after_min: number;
}

/** D-045: on, after 5 minutes. */
export const DEFAULT_LOCK: SyncedLock = { app_lock: true, app_lock_after_min: 5 };

const syncedSchema = z.object({
  app_lock: z.boolean().catch(DEFAULT_LOCK.app_lock),
  app_lock_after_min: z.number().int().min(0).max(60).catch(DEFAULT_LOCK.app_lock_after_min),
});

/**
 * The two fields of `security_prefs` the lock needs, each falling back to D-045's default, as `readSettings` of
 * packages/core does for the group. Read here so the first route of the web app does without the index of the core
 * (06-quality §5, apps/mobile/test/first-route.test.ts).
 */
export function readSyncedLock(stored: unknown): SyncedLock {
  return syncedSchema.catch(DEFAULT_LOCK).parse(stored ?? {});
}

export interface EffectiveLock {
  isEnabled: boolean;
  afterMin: number;
}

/** Device override ?? synced default (F0.4). The override is local to this device and never syncs. */
export function effectiveLock(
  override: LockChoice | undefined,
  synced: SyncedLock = DEFAULT_LOCK,
): EffectiveLock {
  if (override === 'off') return { isEnabled: false, afterMin: 0 };
  if (override !== undefined) return { isEnabled: true, afterMin: override };
  return { isEnabled: synced.app_lock, afterMin: Math.max(0, synced.app_lock_after_min) };
}

/** The effective lock as shown by the setting; a synced timeout outside the choices shows as its minutes. */
export function choiceOf(lock: EffectiveLock): number | 'off' {
  if (!lock.isEnabled) return 'off';
  return LOCK_AFTER_CHOICES.find((after) => after === lock.afterMin) ?? lock.afterMin;
}

/**
 * Whether going from one setting to the other makes the device easier to open: off, or a longer wait. Only the person
 * who can unlock the phone may do that, so it asks for biometrics or the device passcode first.
 */
export function isLoosening(from: EffectiveLock, to: EffectiveLock): boolean {
  if (!from.isEnabled) return false;
  if (!to.isEnabled) return true;
  return to.afterMin > from.afterMin;
}

/**
 * What the device keeps across a restart of the app, in the Keychain/Keystore (or the desktop keychain): when the app
 * last left the screen, whether it was locked then, and the device override. A killed app that comes back reads it.
 */
export interface LockRecord {
  /** Epoch ms when the app last went to the background; absent while it has not since the last unlock. */
  backgroundAt?: number | undefined;
  /** The app was locked when it left: it stays locked however short the absence. */
  isLocked: boolean;
  override?: LockChoice | undefined;
  /** The last synced default this device saw, for the first moments after a cold start, before sync opens. */
  synced?: SyncedLock | undefined;
}

const choiceSchema = z.union([z.literal('off'), ...LOCK_AFTER_CHOICES.map((c) => z.literal(c))]);
const recordSchema = z.object({
  v: z.literal(1),
  backgroundAt: z.number().int().nonnegative().optional(),
  isLocked: z.boolean(),
  override: choiceSchema.optional(),
  synced: z
    .object({ app_lock: z.boolean(), app_lock_after_min: z.number().int().min(0).max(60) })
    .optional(),
});

/** Unreadable or missing: `undefined`, which `shouldLock` treats as locked. */
export function parseRecord(raw: string | null | undefined): LockRecord | undefined {
  if (!raw) return undefined;
  try {
    const parsed = recordSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) return undefined;
    const { v: _version, ...record } = parsed.data;
    return record;
  } catch {
    return undefined;
  }
}

export function serializeRecord(record: LockRecord): string {
  return JSON.stringify({ v: 1, ...record });
}

/**
 * Whether the app must ask for biometrics/passcode before it shows anything. It fails closed: a record that is missing
 * or unreadable, a lock that was on when the app left, or a clock that went backwards all lock. At a cold start a
 * record without `backgroundAt` locks too: the app ended without leaving the screen first, and nobody knows when.
 */
export function shouldLock(
  record: LockRecord | undefined,
  lock: EffectiveLock,
  now: number,
  { isColdStart = false }: { isColdStart?: boolean } = {},
): boolean {
  if (!lock.isEnabled) return false;
  if (!record) return true;
  if (record.isLocked) return true;
  if (record.backgroundAt === undefined) return isColdStart;
  const away = now - record.backgroundAt;
  if (away < 0) return true;
  return away >= lock.afterMin * 60_000;
}
