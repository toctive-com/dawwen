// SPDX-License-Identifier: AGPL-3.0-only
// A provider delivers the same webhook twice, or two at once: exactly one capture or message comes of it
// (E1 F1.1 "duplicate deliveries dedupe on id", 02-architecture §2.13 `whatsapp_messages` unique key). Each webhook
// route joins WEBHOOKS with its task; until the first does, the scenario is pending.
import type { Context, Scenario } from '../scenario.ts';

export interface Webhook {
  /** For the report, such as `calendar (Google)`. */
  name: string;
  /**
   * Delivers one recorded, validly signed delivery to the route from inside the stack and returns the HTTP status;
   * `copies` deliveries of the same event, sent at once.
   */
  deliver(context: Context, copies: number): Promise<number[]>;
  /** How many rows that event made (captures, messages, calendar changes). */
  effects(context: Context): number;
}

/** The webhook routes of the stack. None exists yet: calendar `T4.6-07` (M2), email `T1.7-01`, WhatsApp `T9.2-01`. */
export const WEBHOOKS: readonly Webhook[] = [];

export const duplicateWebhook: Scenario = {
  name: 'duplicate-webhook',
  title: 'A webhook is delivered twice',
  covers: ['E1 F1.1', 'T0.6-14'],
  ...(WEBHOOKS.length === 0
    ? {
        pending:
          'no webhook route exists yet (calendar T4.6-07 in M2, email T1.7-01, WhatsApp T9.2-01)',
      }
    : {}),
  async run(context) {
    for (const webhook of WEBHOOKS) {
      const before = webhook.effects(context);
      const once = await webhook.deliver(context, 1);
      const again = await webhook.deliver(context, 1);
      const together = await webhook.deliver(context, 3);
      const statuses = [...once, ...again, ...together];
      context.check(
        `${webhook.name}: every delivery is acknowledged, so the provider stops retrying`,
        statuses.every((status) => status >= 200 && status < 300),
        statuses.join(', '),
      );
      context.check(
        `${webhook.name}: one event, one effect`,
        webhook.effects(context) - before === 1,
      );
    }
  },
};
