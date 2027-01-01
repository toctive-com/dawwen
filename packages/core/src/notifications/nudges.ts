// SPDX-License-Identifier: AGPL-3.0-only
// The ids and keys that the nudge framework shares with devices and later tasks (E3 F3.7, 02-architecture §2.8, §7.2).
import type { NudgeKind } from '../enums.js';
import { deterministicId } from '../ids.js';

/** The id of the `nudge_rules` row of a kind: a UUIDv5 of tenant, user and kind (02 §2.8), one rule per kind and user. */
export const nudgeRuleId = (tenantId: string, userId: string, kind: NudgeKind): string =>
  deterministicId(tenantId, 'nudge_rules', userId, kind);

/** What a trigger may use as the key of one nudge: short, printable, no spaces. */
export const NUDGE_KEY_PATTERN = /^[\w.:-]{1,200}$/;

/**
 * The `notifications.dedupe_key` of a nudge: the trigger's key inside the namespace of its kind, so two kinds never
 * collide and a nudge is stored once per tenant however often its trigger proposes it (F3.7 Behavior 3).
 */
export function nudgeDedupeKey(kind: NudgeKind, key: string): string {
  if (!NUDGE_KEY_PATTERN.test(key))
    throw new TypeError('A nudge key is 1-200 letters, digits, or . _ : -');
  return `nudge:${kind}:${key}`;
}
