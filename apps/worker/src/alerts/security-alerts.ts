// SPDX-License-Identifier: AGPL-3.0-only
// The worker rule of the security alert class (06-quality §8.3, F0.8, T0.8-05): every minute it reads the new
// `security_events` of each tenant, decides with infra/alerts/security.yaml and tells the owner by email and push.
import { randomBytes } from 'node:crypto';
import { createIdGenerator, SYSTEM_TENANT_ID } from '@dawwen/core';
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
import { and, asc, desc, eq, gt, inArray, lte, max, sql } from 'drizzle-orm';
import type { PgBoss } from 'pg-boss';
import { type AlertPush, type AlertPushes, planDelivery } from './delivery.js';
import { decide, type FiredAlert } from './evaluate.js';
import { alertEmail, type Links, summaryEmail } from './messages.js';
import { lookbackMs, type SecurityEventKind, type SecurityRules, watchedKinds } from './rules.js';

export const SECURITY_ALERTS = 'alerts.security';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** The first run of a tenant reads this far back. */
const FIRST_RUN_MS = 15 * MINUTE;
/** After a long stop, older events are not alerted any more: the Security activity screen has them. */
const CATCH_UP_MS = 24 * HOUR;
/** A flood is still a flood with this many rows; the newest count. */
const MAX_EVENTS = 20_000;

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

interface Prepared {
  mails: { mail: Mail; alertIds: string[] }[];
  push?: { push: AlertPush; alertIds: string[] };
  fired: number;
  repeats: number;
}

export interface RunResult {
  tenants: number;
  fired: number;
  repeats: number;
  failed: number;
}

const {
  security_alert_cursors: cursors,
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
    // The next minute runs again, so a failed run is not retried; a stuck one expires before it.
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
    const result: RunResult = { tenants: tenants.length, fired: 0, repeats: 0, failed: 0 };
    for (const tenant of tenants) {
      try {
        const prepared = await this.app.withTenant({ tenantId: tenant.id }, (tx) =>
          this.prepare(tx, tenant.id, tenant.id === SYSTEM_TENANT_ID || tenant.synthetic, now),
        );
        if (!prepared) continue;
        result.fired += prepared.fired;
        result.repeats += prepared.repeats;
        result.failed += await this.deliver(tenant.id, prepared);
      } catch (error) {
        this.options.log.error('Security alerts failed', { tenant_id: tenant.id, error });
      }
    }
    if (result.fired > 0) this.options.log.info('Security alerts fired', { count: result.fired });
    return result;
  }

  /** Decides and records the alerts of one tenant, and writes their messages. They go out after the commit. */
  private async prepare(
    tx: Transaction,
    tenantId: string,
    toOperator: boolean,
    now: Date,
  ): Promise<Prepared | undefined> {
    const { rules, pushes, links } = this.options;
    const [cursor] = await tx.select().from(cursors);
    const from = new Date(
      Math.max(
        cursor?.evaluated_until.getTime() ?? now.getTime() - FIRST_RUN_MS,
        now.getTime() - CATCH_UP_MS,
      ),
    );
    if (from >= now) return undefined;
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
      .where(and(inArray(events.kind, kinds), gt(events.at, start), lte(events.at, now)))
      .orderBy(desc(events.at))
      .limit(MAX_EVENTS);
    const decision = decide({
      rules,
      system: tenantId === SYSTEM_TENANT_ID,
      from,
      to: now,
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
    await tx
      .insert(cursors)
      .values({ tenant_id: tenantId, evaluated_until: now })
      .onConflictDoUpdate({ target: cursors.tenant_id, set: { evaluated_until: now } });
    if (decision.fire.length === 0) {
      return { mails: [], fired: 0, repeats: decision.repeats.length };
    }

    const reader = toOperator ? this.operatorReader() : await ownerReader(tx);
    const [sent] = await tx
      .select({
        emails: sql<number>`count(*) FILTER (WHERE ${alerts.email} = 'sent')::int`,
        pushes: sql<number>`count(*) FILTER (WHERE ${alerts.push} = 'sent')::int`,
      })
      .from(alerts)
      .where(gt(alerts.fired_at, new Date(now.getTime() - HOUR)));
    const plan = planDelivery(decision.fire.length, rules, sent ?? { emails: 0, pushes: 0 }, {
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

    const mails: Prepared['mails'] = [];
    if (reader) {
      const mailOf = (id: string, content: ReturnType<typeof alertEmail>): Mail => ({
        to: reader.email,
        ...renderEmail(reader.writer, content),
        // A retry of the same alert is not sent twice (Resend keeps the key for 24 hours).
        idempotencyKey: `security-alert/${id}`,
      });
      for (const index of plan.single) {
        const item = fired[index];
        if (item)
          mails.push({
            mail: mailOf(item.id, alertEmail(reader.writer, item.alert, links)),
            alertIds: [item.id],
          });
      }
      const summarised = plan.summary.flatMap((index) => fired[index] ?? []);
      const [carrier] = summarised;
      if (carrier) {
        const content = summaryEmail(
          reader.writer,
          summarised.map(({ alert }) => alert),
          links,
        );
        mails.push({ mail: mailOf(carrier.id, content), alertIds: summarised.map(({ id }) => id) });
      }
    }
    const push = plan.pushOnce
      ? {
          push: {
            tenantId,
            to: toOperator ? ('operator' as const) : { userIds: reader?.userIds ?? [] },
            alerts: fired.map(({ alert }) => ({
              kind: alert.kind,
              deviceId: alert.deviceId,
              at: alert.lastEventAt,
            })),
          },
          alertIds: fired.map(({ id }) => id),
        }
      : undefined;
    return { mails, ...(push && { push }), fired: fired.length, repeats: decision.repeats.length };
  }

  /** Sends after the commit; a channel that fails marks its alerts `failed`. Returns how many alerts failed. */
  private async deliver(tenantId: string, { mails, push }: Prepared): Promise<number> {
    const failedEmail: string[] = [];
    for (const { mail, alertIds } of mails) {
      try {
        await this.options.mailer.send(mail);
      } catch (error) {
        this.options.log.error('Security alert mail not sent', { tenant_id: tenantId, error });
        failedEmail.push(...alertIds);
      }
    }
    const failedPush =
      push && !(await this.options.pushes.send(push.push).catch(() => false)) ? push.alertIds : [];
    if (failedEmail.length + failedPush.length === 0) return 0;
    await this.app.withTenant({ tenantId }, async (tx) => {
      if (failedEmail.length > 0) {
        await tx.update(alerts).set({ email: 'failed' }).where(inArray(alerts.id, failedEmail));
      }
      if (failedPush.length > 0) {
        await tx.update(alerts).set({ push: 'failed' }).where(inArray(alerts.id, failedPush));
      }
    });
    return new Set([...failedEmail, ...failedPush]).size;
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
