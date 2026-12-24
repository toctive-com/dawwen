// SPDX-License-Identifier: AGPL-3.0-only
// How the alerts of one run reach their recipient (06-quality §8.3, F0.8): every alert by email up to a limit an hour,
// and one push for the whole run up to a limit an hour. Pure, apart from the channels at the end.
import type { AlertDelivery } from '@dawwen/core';
import type { SecurityEventKind } from './rules.js';

export interface Limits {
  emailPerHour: number;
  pushPerHour: number;
}

/** The messages to this recipient in the last hour, whether they went out yet or not. */
export interface SentLastHour {
  emails: number;
  pushes: number;
}

export interface Plan {
  /** By alert, in the order given. */
  email: AlertDelivery[];
  push: AlertDelivery[];
  /** Alerts that get their own email. */
  single: number[];
  /** Alerts that share the one email at the limit, which lists them. Empty when none. */
  summary: number[];
  /** Whether one push goes out for the run. */
  pushOnce: boolean;
}

/**
 * Plans the delivery of `count` alerts. Emails: one per alert; at the limit, the last allowed email lists the rest; past
 * it, nothing (the Security activity screen still has them). Push: one for the run, which the first alert carries.
 */
export function planDelivery(
  count: number,
  { emailPerHour, pushPerHour }: Limits,
  sent: SentLastHour,
  { hasRecipient, pushAvailable }: { hasRecipient: boolean; pushAvailable: boolean },
): Plan {
  const indexes = Array.from({ length: count }, (_, index) => index);
  const left = Math.max(0, emailPerHour - sent.emails);
  const fits = count <= left;
  const single = !hasRecipient ? [] : fits ? indexes : indexes.slice(0, Math.max(0, left - 1));
  const summary = !hasRecipient || fits || left === 0 ? [] : indexes.slice(single.length);
  const email = indexes.map((index): AlertDelivery => {
    if (!hasRecipient) return 'no_recipient';
    if (single.includes(index) || summary[0] === index) return 'pending';
    return summary.includes(index) ? 'collapsed' : 'rate_limited';
  });
  const pushOnce = pushAvailable && count > 0 && sent.pushes < pushPerHour;
  const push = indexes.map((index): AlertDelivery => {
    if (!pushAvailable) return 'unavailable';
    if (!pushOnce) return 'rate_limited';
    return index === 0 ? 'pending' : 'collapsed';
  });
  return { email, push, single, summary, pushOnce };
}

/** What a push of security alerts says: kinds and times only, never content (02-architecture §4.2). */
export interface AlertPush {
  tenantId: string;
  /** The owner of a tenant, or the operator for the system tenant and synthetic tenants. */
  to: { userIds: readonly string[] } | 'operator';
  alerts: readonly { kind: SecurityEventKind; deviceId: string | null; at: Date }[];
}

/** The push channel. It arrives with F4.3; until then `noAlertPushes` says so in every alert row. */
export interface AlertPushes {
  readonly available: boolean;
  /** Returns whether it was delivered. Never throws. */
  send(push: AlertPush): Promise<boolean>;
}

export const noAlertPushes: AlertPushes = { available: false, send: () => Promise.resolve(false) };

/** For tests: keeps what would have been delivered. */
export function createMemoryAlertPushes(): AlertPushes & { sent: AlertPush[] } {
  const sent: AlertPush[] = [];
  return {
    available: true,
    sent,
    send: (push) => {
      sent.push(push);
      return Promise.resolve(true);
    },
  };
}
