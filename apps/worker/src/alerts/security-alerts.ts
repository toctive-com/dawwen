// SPDX-License-Identifier: AGPL-3.0-only
// The worker rule of the security alert class (06-quality §8.3, F0.8, T0.8-05): every minute it reads the new
// `security_events` of each tenant, decides with infra/alerts/security.yaml and tells the owner by email and push.
import { randomBytes } from 'node:crypto';
import { type AlertChannel, createIdGenerator, SYSTEM_TENANT_ID } from '@dawwen/core';
import type { Locale } from '@dawwen/i18n';
import { type Database, schema, type Transaction } from '@dawwen/db';
import {
  createWriter,
  loadRecipient,
  type Mail,
  type Mailer,
  type Recipient,
  renderEmail,
  type Writer,
} from '@dawwen/notify';
import { type Logger, withJobSpan } from '@dawwen/observability';
import type { OnApplicationBootstrap } from '@nestjs/common';
import { and, asc, desc, eq, gt, inArray, isNotNull, lte, max, sql } from 'drizzle-orm';
import type { PgBoss } from 'pg-boss';
import { type AlertPush, type AlertPushes, planDelivery, type SentLastHour } from './delivery.js';
import { decide, type FiredAlert } from './evaluate.js';
import { alertEmail, type Links, summaryEmail } from './messages.js';
import { lookbackMs, type SecurityEventKind, type SecurityRules, watchedKinds } from './rules.js';

export const SECURITY_ALERTS = 'alerts.security';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/**
 * How far behind the clock the rule reads. `security_events.at` is the API's clock when it wrote the row, and the row
 * is only seen once its transaction commits, which can be later; a cursor at `now` would skip such a row for good. The
 * lag is far above the time of an API transaction plus the clock skew between the containers, so every row has
 * committed before its moment is read. Alerts arrive that much later. docs/ops/security-alerts.md has the trade-off.
 */
export const EVALUATION_LAG_MS = 2 * MINUTE;
/** The first run of a tenant reads this far back. */
const FIRST_RUN_MS = 15 * MINUTE;
/** After a long stop, older events are not alerted any more: the Security activity screen has them. */
const CATCH_UP_MS = 24 * HOUR;
/** A flood is still a flood with this many rows; the newest count. */
const MAX_EVENTS = 20_000;
/** A message is tried again for this long: Resend keeps an idempotency key for 24 hours. */
export const RETRY_FOR_MS = 24 * HOUR;
/** Attempts of one message, the first one included. */
export const MAX_ATTEMPTS = 8;
/** Messages of one tenant that one run sends, new ones and retries together. */
const MAX_SENDS_PER_RUN = 50;

/** The wait after the n-th failed attempt: 2, 4, 8 … 128 minutes. */
export const retryDelayMs = (attempts: number) => 2 * MINUTE * 2 ** Math.max(0, attempts - 1);

const newId = createIdGenerator({
  now: () => Date.now(),
  randomBytes: (length) => randomBytes(length),
});

export interface SecurityAlertOptions {
  rules: SecurityRules;
  mailer: Mailer;
  pushes: AlertPushes;
  /** Receives the alerts of the system tenant and of synthetic tenants. Without it they are only logged. */
  operator?: { email: string; locale: Locale } | undefined;
  links: Links;
  clock: () => Date;
  log: Logger;
}

/** Who reads the alerts of one tenant. */
interface Reader {
  email: string;
  writer: Writer;
  userIds: string[];
}

/** A row of the outbox that this run sends. */
interface Outgoing {
  id: string;
  channel: AlertChannel;
  alerts: string[];
  payload: Record<string, unknown>;
  attempts: number;
}

interface Prepared {
  outbox: Outgoing[];
  fired: number;
  repeats: number;
}

export interface RunResult {
  tenants: number;
  fired: number;
  repeats: number;
  /** Messages, new or tried again, that went out. */
  sent: number;
  /** Messages that failed in this run; they are tried again later unless they ran out of attempts. */
  failed: number;
}

const {
  security_alert_cursors: cursors,
  security_alert_messages: messages,
  security_alerts: alerts,
  security_events: events,
} = schema;

export class SecurityAlerts implements OnApplicationBootstrap {
  constructor(
    private readonly boss: PgBoss,
    /** `dawwen_app`: works inside one tenant. */
    private readonly app: Database,
    /** `dawwen_ops`: lists the tenants. */
    private readonly ops: Database,
    private readonly options: SecurityAlertOptions,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    // `singleton`: one run at a time, also with several workers, so dedupe sees every alert before it.
    await this.boss.createQueue(SECURITY_ALERTS, { policy: 'singleton' });
    // The next minute runs again and picks up what is left in the outbox, so a failed run is not retried.
    await this.boss.updateQueue(SECURITY_ALERTS, { retryLimit: 0, expireInSeconds: 120 });
    await this.boss.work(SECURITY_ALERTS, ([job]) =>
      job
        ? withJobSpan(SECURITY_ALERTS, job, () => this.run().then(() => undefined))
        : Promise.resolve(),
    );
    await this.boss.schedule(SECURITY_ALERTS, '* * * * *');
  }

  /** One run over every tenant. A tenant that fails is logged and does not stop the others. */
  async run(): Promise<RunResult> {
    const now = this.options.clock();
    const tenants = await this.ops.withTenant({ tenantId: SYSTEM_TENANT_ID }, (tx) =>
      tx
        .select({ id: schema.tenants.id, synthetic: schema.tenants.synthetic })
        .from(schema.tenants)
        .orderBy(asc(schema.tenants.id)),
    );
    const result: RunResult = { tenants: tenants.length, fired: 0, repeats: 0, sent: 0, failed: 0 };
    for (const tenant of tenants) {
      try {
        const prepared = await this.app.withTenant({ tenantId: tenant.id }, (tx) =>
          this.prepare(tx, tenant.id, tenant.id === SYSTEM_TENANT_ID || tenant.synthetic, now),
        );
        result.fired += prepared.fired;
        result.repeats += prepared.repeats;
        const delivered = await this.deliver(tenant.id, prepared.outbox, now);
        result.sent += delivered.sent;
        result.failed += delivered.failed;
      } catch (error) {
        this.options.log.error('Security alerts failed', { tenant_id: tenant.id, error });
      }
    }
    if (result.fired > 0) this.options.log.info('Security alerts fired', { count: result.fired });
    return result;
  }

  /**
   * Decides and records the alerts of one tenant and writes their messages to the outbox, in one transaction. Returns
   * the messages to send after the commit: the new ones and the earlier ones that are due again.
   */
  private async prepare(
    tx: Transaction,
    tenantId: string,
    toOperator: boolean,
    now: Date,
  ): Promise<Prepared> {
    // The messages from earlier runs that are due, read before this run adds its own.
    const due = await dueMessages(tx, now);
    const evaluated = await this.evaluate(tx, tenantId, toOperator, now);
    const outbox = [...evaluated.outbox, ...due].slice(0, MAX_SENDS_PER_RUN);
    return { ...evaluated, outbox };
  }

  private async evaluate(
    tx: Transaction,
    tenantId: string,
    toOperator: boolean,
    now: Date,
  ): Promise<Prepared> {
    const { rules, pushes, links } = this.options;
    const to = new Date(now.getTime() - EVALUATION_LAG_MS);
    const [cursor] = await tx.select().from(cursors);
    const from = new Date(
      Math.max(
        cursor?.evaluated_until.getTime() ?? to.getTime() - FIRST_RUN_MS,
        to.getTime() - CATCH_UP_MS,
      ),
    );
    if (from >= to) return { outbox: [], fired: 0, repeats: 0 };
    const start = new Date(from.getTime() - lookbackMs(rules));
    const kinds = watchedKinds(rules);
    const loaded = await tx
      .select({
        kind: events.kind,
        device_id: events.device_id,
        at: events.at,
        detail: events.detail,
        ip_hash: events.ip_hash,
      })
      .from(events)
      .where(and(inArray(events.kind, kinds), gt(events.at, start), lte(events.at, to)))
      .orderBy(desc(events.at))
      .limit(MAX_EVENTS);
    const decision = decide({
      rules,
      system: tenantId === SYSTEM_TENANT_ID,
      from,
      to,
      events: loaded.reverse(),
      previousAt: await previousEvents(tx, rules, start),
      recent: await recentAlerts(tx, new Date(now.getTime() - rules.dedupeMs)),
    });

    for (const { alert, events: count } of decision.repeats) {
      await tx
        .update(alerts)
        .set({ repeats: sql`${alerts.repeats} + ${count}` })
        .where(eq(alerts.id, alert.id));
    }
    // The spans of two runs touch and never overlap, so every event is decided once.
    await tx
      .insert(cursors)
      .values({ tenant_id: tenantId, evaluated_until: to })
      .onConflictDoUpdate({ target: cursors.tenant_id, set: { evaluated_until: to } });
    if (decision.fire.length === 0) {
      return { outbox: [], fired: 0, repeats: decision.repeats.length };
    }

    const reader = toOperator ? this.operatorReader() : await ownerReader(tx);
    const plan = planDelivery(decision.fire.length, rules, await sentLastHour(tx, now), {
      hasRecipient: reader !== undefined,
      pushAvailable: pushes.available,
    });
    const fired = decision.fire.map((alert, index) => ({ alert, id: newId(), index }));
    await tx.insert(alerts).values(
      fired.map(({ alert, id, index }) => ({
        id,
        tenant_id: tenantId,
        rule: alert.rule.id,
        kind: alert.kind,
        device_id: alert.deviceId,
        first_event_at: alert.firstEventAt,
        last_event_at: alert.lastEventAt,
        events: alert.events,
        email: plan.email[index] ?? 'failed',
        push: plan.push[index] ?? 'failed',
        fired_at: now,
      })),
    );

    const outbox: Outgoing[] = [];
    const add = (channel: AlertChannel, alertIds: string[], payload: (id: string) => object) => {
      const id = newId();
      outbox.push({
        id,
        channel,
        alerts: alertIds,
        payload: payload(id) as Record<string, unknown>,
        attempts: 0,
      });
    };
    if (reader) {
      const mailOf = (content: ReturnType<typeof alertEmail>) => (id: string) =>
        ({
          to: reader.email,
          ...renderEmail(reader.writer, content),
          // Every attempt of this message has the same key, so Resend sends it once (it keeps the key for 24 hours).
          idempotencyKey: `security-alert/${id}`,
        }) satisfies Mail;
      for (const index of plan.single) {
        const item = fired[index];
        if (item) add('email', [item.id], mailOf(alertEmail(reader.writer, item.alert, links)));
      }
      const summarised = plan.summary.flatMap((index) => fired[index] ?? []);
      if (summarised.length > 0) {
        const content = summaryEmail(
          reader.writer,
          summarised.map(({ alert }) => alert),
          links,
        );
        add(
          'email',
          summarised.map(({ id }) => id),
          mailOf(content),
        );
      }
    }
    if (plan.pushOnce) {
      add(
        'push',
        fired.map(({ id }) => id),
        () => ({
          tenantId,
          to: toOperator ? 'operator' : { userIds: reader?.userIds ?? [] },
          alerts: fired.map(({ alert }) => ({
            kind: alert.kind,
            deviceId: alert.deviceId,
            at: alert.lastEventAt.toISOString(),
          })),
        }),
      );
    }
    if (outbox.length > 0) {
      await tx.insert(messages).values(
        outbox.map(({ id, channel, alerts: carried, payload }) => ({
          id,
          tenant_id: tenantId,
          channel,
          alerts: carried,
          payload,
          status: 'pending' as const,
          // If the worker stops between the commit and the send, a later run sends it.
          next_attempt_at: new Date(now.getTime() + retryDelayMs(1)),
          created_at: now,
        })),
      );
    }
    return { outbox, fired: fired.length, repeats: decision.repeats.length };
  }

  /** Sends after the commit, then records each outcome on the message and on the alerts that it carries. */
  private async deliver(
    tenantId: string,
    outbox: readonly Outgoing[],
    now: Date,
  ): Promise<{ sent: number; failed: number }> {
    if (outbox.length === 0) return { sent: 0, failed: 0 };
    const outcomes: { message: Outgoing; ok: boolean }[] = [];
    for (const message of outbox) {
      outcomes.push({ message, ok: await this.send(tenantId, message) });
    }
    await this.app.withTenant({ tenantId }, async (tx) => {
      for (const { message, ok } of outcomes) {
        const attempts = message.attempts + 1;
        const retry = !ok && attempts < MAX_ATTEMPTS;
        const status = ok ? 'sent' : 'failed';
        await tx
          .update(messages)
          .set({
            status,
            attempts,
            next_attempt_at: retry ? new Date(now.getTime() + retryDelayMs(attempts)) : null,
            // The address and the text are not kept once nothing more will be sent.
            ...(!retry && { payload: null }),
          })
          .where(eq(messages.id, message.id));
        // Only the alert that the message stands for; the others in it stay `collapsed`.
        const column = message.channel === 'email' ? alerts.email : alerts.push;
        await tx
          .update(alerts)
          .set(message.channel === 'email' ? { email: status } : { push: status })
          .where(and(inArray(alerts.id, message.alerts), inArray(column, ['pending', 'failed'])));
      }
    });
    const failed = outcomes.filter(({ ok }) => !ok).length;
    return { sent: outcomes.length - failed, failed };
  }

  private async send(tenantId: string, { channel, payload }: Outgoing): Promise<boolean> {
    if (channel === 'push') {
      return this.options.pushes.send(pushFrom(payload)).catch(() => false);
    }
    try {
      await this.options.mailer.send(payload as unknown as Mail);
      return true;
    } catch (error) {
      this.options.log.error('Security alert mail not sent', { tenant_id: tenantId, error });
      return false;
    }
  }

  private operatorReader(): Reader | undefined {
    const { operator } = this.options;
    if (!operator) return undefined;
    const recipient: Recipient = {
      locale: operator.locale,
      numerals: 'latn',
      gender: null,
      timeZone: 'Africa/Cairo',
    };
    return { email: operator.email, writer: createWriter(recipient), userIds: [] };
  }
}

/** The owner of the tenant, written to in the owner's language. Undefined when there is none. */
async function ownerReader(tx: Transaction): Promise<Reader | undefined> {
  const { users } = schema;
  const [owner] = await tx
    .select({ id: users.id, email: users.email })
    .from(users)
    .where(and(eq(users.role, 'owner'), eq(users.status, 'active')))
    .orderBy(asc(users.created_at))
    .limit(1);
  if (!owner) return undefined;
  const recipient = await loadRecipient(tx, { userId: owner.id });
  return recipient && { email: owner.email, writer: createWriter(recipient), userIds: [owner.id] };
}

/** The last event of each `or_first_after` kind before `start`, within the quiet spell that matters. */
async function previousEvents(
  tx: Transaction,
  rules: SecurityRules,
  start: Date,
): Promise<Partial<Record<SecurityEventKind, Date>>> {
  const quiet = rules.rows.flatMap(({ kinds, fire }) =>
    fire.type === 'count' && fire.firstAfterMs !== undefined
      ? kinds.map((kind) => ({ kind, ms: fire.firstAfterMs }))
      : [],
  );
  if (quiet.length === 0) return {};
  const longest = Math.max(...quiet.map(({ ms }) => ms ?? 0));
  const rows = await tx
    .select({ kind: events.kind, at: max(events.at) })
    .from(events)
    .where(
      and(
        inArray(
          events.kind,
          quiet.map(({ kind }) => kind),
        ),
        lte(events.at, start),
        gt(events.at, new Date(start.getTime() - longest)),
      ),
    )
    .groupBy(events.kind);
  return Object.fromEntries(rows.flatMap(({ kind, at }) => (at ? [[kind, at]] : [])));
}

/** The messages from earlier runs to try again: not sent, due, and young enough for their idempotency key. */
async function dueMessages(tx: Transaction, now: Date): Promise<Outgoing[]> {
  const youngest = new Date(now.getTime() - RETRY_FOR_MS);
  // Older ones are given up: what they would have said is no longer kept.
  await tx
    .update(messages)
    .set({ payload: null, next_attempt_at: null })
    .where(and(isNotNull(messages.next_attempt_at), lte(messages.created_at, youngest)));
  const rows = await tx
    .select({
      id: messages.id,
      channel: messages.channel,
      alerts: messages.alerts,
      payload: messages.payload,
      attempts: messages.attempts,
    })
    .from(messages)
    .where(
      and(
        inArray(messages.status, ['pending', 'failed']),
        lte(messages.next_attempt_at, now),
        gt(messages.created_at, youngest),
        isNotNull(messages.payload),
      ),
    )
    .orderBy(asc(messages.created_at))
    .limit(MAX_SENDS_PER_RUN);
  return rows.flatMap(({ payload, ...row }) => (payload ? [{ ...row, payload }] : []));
}

/**
 * The messages of the last hour, by channel. A retry adds no row, so the limits of security.yaml hold however often a
 * message is tried.
 */
async function sentLastHour(tx: Transaction, now: Date): Promise<SentLastHour> {
  const rows = await tx
    .select({ channel: messages.channel, count: sql<number>`count(*)::int` })
    .from(messages)
    .where(gt(messages.created_at, new Date(now.getTime() - HOUR)))
    .groupBy(messages.channel);
  const of = (channel: AlertChannel) => rows.find((row) => row.channel === channel)?.count ?? 0;
  return { emails: of('email'), pushes: of('push') };
}

/** A push as the outbox keeps it, with its times as text. */
function pushFrom(payload: Record<string, unknown>): AlertPush {
  const push = payload as unknown as Omit<AlertPush, 'alerts'> & {
    alerts: { kind: SecurityEventKind; deviceId: string | null; at: string }[];
  };
  return { ...push, alerts: push.alerts.map((alert) => ({ ...alert, at: new Date(alert.at) })) };
}

async function recentAlerts(tx: Transaction, since: Date): Promise<FiredAlert[]> {
  const rows = await tx
    .select({
      id: alerts.id,
      kind: alerts.kind,
      deviceId: alerts.device_id,
      firedAt: alerts.fired_at,
    })
    .from(alerts)
    .where(gt(alerts.fired_at, since));
  return rows;
}
