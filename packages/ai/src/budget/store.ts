// SPDX-License-Identifier: AGPL-3.0-only
// Reads and writes `ai_budgets` (02-architecture §2.11, 03-ai §8.2). Every cost of `ai_usage` is added to the row of its
// tenant, scope and Cairo month in the same transaction as the usage row, under a lock on that row; the worker's
// reconciliation every 15 minutes sets it back to the sum of `ai_usage`. Crossing an alert level writes one notification
// per level and month for each owner, on the push channel, which delivers from F4.3.
import { randomBytes } from 'node:crypto';
import {
  addDays,
  type BudgetState,
  createIdGenerator,
  DEFAULT_ZONE,
  isoDate,
  type LocalDate,
  localDateOf,
  type SpendScope,
} from '@dawwen/core';
import { type Database, schema, type Transaction } from '@dawwen/db';
import { and, eq, gte, sql } from 'drizzle-orm';
import {
  BUDGET_DEFAULTS,
  crossedLevels,
  ESCALATION_CAP,
  type EscalationRefusal,
  type EscalationRule,
  mayEscalate,
  NON_OWNER_CAPTURE_PCT,
  type Pace,
  paceOf,
  stateOf,
} from './policy.js';

const { ai_budgets, ai_usage, notifications, tenants, users } = schema;
const newId = createIdGenerator({ now: Date.now, randomBytes });

/** The kind of the in-app notification of a crossed alert level. */
export const BUDGET_ALERT_KIND = 'budget_alert';
/** The kind of the note that AI spend runs ahead of the budget, so deeper answers are fewer (§8.2 pacing guard). */
export const BUDGET_PACE_KIND = 'budget_pace';

export interface Budget {
  id: string;
  scope: SpendScope;
  /** The first day of the month in Cairo, as `YYYY-MM-DD`. */
  periodStart: string;
  capUsd: number;
  spentUsd: number;
  alertLevels: number[];
  state: BudgetState;
  /** Today's escalations in Cairo. */
  escalationsToday: number;
  /** The owner's daily limit, before the pacing guard. */
  escalationCap: number;
  nonOwnerCapturePct: number;
}

export interface BudgetStatus extends Budget {
  /** Today's limit of escalations after the pacing guard. */
  pace: Pace;
}

/** The row as read, with the day its counter belongs to. */
interface Row extends Budget {
  escalationsDay: string | null;
}

export interface SpendChange {
  scope: SpendScope;
  periodStart: string;
  beforeUsd: number;
  afterUsd: number;
  capUsd: number;
  state: BudgetState;
  /** The alert levels this change passed. */
  alerts: number[];
}

/** How long into a month the last one is reconciled again. */
const LATE_COST_DAYS = 3;

const today = (now: Date): LocalDate => localDateOf(now, DEFAULT_ZONE);
const monthOf = (day: LocalDate) => isoDate({ ...day, day: 1 });
const cairoDate = (column: unknown) => sql`(${column} AT TIME ZONE ${DEFAULT_ZONE})::date`;

/** The scope that the AI calls of a tenant count in: `ops` for a synthetic tenant (06-quality §2.7.1), else `ai`. */
async function aiScopeOf(tx: Transaction, tenantId: string): Promise<SpendScope> {
  const [row] = await tx
    .select({ synthetic: tenants.synthetic })
    .from(tenants)
    .where(eq(tenants.id, tenantId));
  return row?.synthetic ? 'ops' : 'ai';
}

/**
 * The row of the month, locked for this transaction. A month's first row takes the cap, alert levels and limits of the
 * tenant's latest earlier row of the scope, so what the owner set carries over; else the defaults of the scope.
 */
async function lockMonth(
  tx: Transaction,
  tenantId: string,
  scope: SpendScope,
  periodStart: string,
): Promise<Row> {
  const defaults = BUDGET_DEFAULTS[scope];
  await tx.execute(sql`
    INSERT INTO ai_budgets (id, tenant_id, scope, period_start, cap_usd, alert_levels, escalation_cap,
        non_owner_capture_pct)
    SELECT ${newId()}, ${tenantId}, ${scope}, ${periodStart},
        coalesce(prev.cap_usd, ${defaults.capUsd}),
        coalesce(prev.alert_levels, ${`{${defaults.alertLevels.join(',')}}`}::integer[]),
        coalesce(prev.escalation_cap, ${ESCALATION_CAP}),
        coalesce(prev.non_owner_capture_pct, ${NON_OWNER_CAPTURE_PCT})
      FROM (SELECT) AS one
      LEFT JOIN LATERAL (
        SELECT cap_usd, alert_levels, escalation_cap, non_owner_capture_pct FROM ai_budgets
          WHERE tenant_id = ${tenantId} AND scope = ${scope} AND period_start < ${periodStart}
          ORDER BY period_start DESC LIMIT 1
      ) AS prev ON true
    ON CONFLICT (tenant_id, scope, period_start) DO NOTHING`);
  const [row] = await tx
    .select()
    .from(ai_budgets)
    .where(
      and(
        eq(ai_budgets.tenant_id, tenantId),
        eq(ai_budgets.scope, scope),
        eq(ai_budgets.period_start, periodStart),
      ),
    )
    .for('update');
  if (!row) throw new Error(`The budget ${scope} ${periodStart} is missing`);
  return {
    id: row.id,
    scope: row.scope,
    periodStart: row.period_start,
    capUsd: row.cap_usd,
    spentUsd: row.spent_usd,
    alertLevels: row.alert_levels,
    state: row.state,
    escalationsToday: row.escalations_today,
    escalationCap: row.escalation_cap,
    nonOwnerCapturePct: row.non_owner_capture_pct,
    escalationsDay: row.escalations_day,
  };
}

interface OwnerNote {
  kind: string;
  /** The client words it from the payload in the owner's language. */
  payload: Record<string, unknown>;
  priority: number;
  /** Once per owner and key. */
  dedupeKey: string;
}

/** Writes an in-app notification for every owner of the tenant, once per key. */
async function notifyOwners(tx: Transaction, tenantId: string, notes: readonly OwnerNote[]) {
  if (notes.length === 0) return;
  const owners = await tx
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.tenant_id, tenantId), eq(users.role, 'owner')));
  for (const note of notes) {
    for (const owner of owners) {
      await tx
        .insert(notifications)
        .values({
          id: newId(),
          tenant_id: tenantId,
          user_id: owner.id,
          kind: note.kind,
          payload: note.payload,
          priority: note.priority,
          channels: ['push'],
          dedupe_key: `${note.dedupeKey}:${owner.id}`,
        })
        .onConflictDoNothing();
    }
  }
}

/** One alert per crossed level and month. */
const levelNotes = (change: SpendChange): OwnerNote[] =>
  change.alerts.map((level) => ({
    kind: BUDGET_ALERT_KIND,
    payload: {
      scope: change.scope,
      level,
      period_start: change.periodStart,
      cap_usd: change.capUsd,
      spent_usd: Number(change.afterUsd.toFixed(6)),
    },
    priority: level >= 100 ? 1 : level >= 80 ? 2 : 3,
    dedupeKey: `budget:${change.scope}:${change.periodStart}:${level}`,
  }));

async function setSpent(
  tx: Transaction,
  tenantId: string,
  budget: Budget,
  afterUsd: number,
): Promise<SpendChange> {
  const after = Math.max(0, afterUsd);
  const state = stateOf(after, budget.capUsd);
  await tx.update(ai_budgets).set({ spent_usd: after, state }).where(eq(ai_budgets.id, budget.id));
  const change: SpendChange = {
    scope: budget.scope,
    periodStart: budget.periodStart,
    beforeUsd: budget.spentUsd,
    afterUsd: after,
    capUsd: budget.capUsd,
    state,
    alerts: crossedLevels(budget.spentUsd, after, budget.capUsd, budget.alertLevels),
  };
  await notifyOwners(tx, tenantId, levelNotes(change));
  return change;
}

/**
 * Adds the cost of one call to the budget of its tenant (`ai`, or `ops` for a synthetic tenant) and month, inside the
 * transaction that writes its `ai_usage` row. Model and speech costs alike: an adapter of a dedicated provider reports
 * its cost through the same usage row.
 */
export async function addSpend(
  tx: Transaction,
  tenantId: string,
  costUsd: number,
  now: Date,
): Promise<SpendChange | null> {
  if (!(costUsd > 0)) return null;
  const scope = await aiScopeOf(tx, tenantId);
  const budget = await lockMonth(tx, tenantId, scope, monthOf(today(now)));
  return setSpent(tx, tenantId, budget, budget.spentUsd + costUsd);
}

/** The spend per day of the Cairo month of `day`, before `day`, from `ai_usage`. */
async function dailySpend(
  tx: Transaction,
  periodStart: string,
  until: string,
): Promise<Map<number, number>> {
  const day = cairoDate(ai_usage.created_at);
  const rows = await tx
    .select({
      day: sql<number>`extract(day FROM ${day})::integer`,
      cost: sql<number>`coalesce(sum(${ai_usage.cost_usd}), 0)::float8`,
    })
    .from(ai_usage)
    .where(
      and(
        // The index on (tenant_id, created_at) finds the rows; Cairo is never more than a day ahead of UTC.
        gte(ai_usage.created_at, sql`${periodStart}::timestamptz - interval '1 day'`),
        sql`${day} >= ${periodStart}::date AND ${day} < ${until}::date`,
      ),
    )
    // By position: the same expression twice would bind its parameters twice, and Postgres would not match them.
    .groupBy(sql`1`);
  return new Map(rows.map((row) => [row.day, row.cost]));
}

async function statusOf(tx: Transaction, row: Row, now: Date): Promise<BudgetStatus> {
  const day = today(now);
  const { escalationsDay, ...budget } = row;
  const daily = await dailySpend(tx, budget.periodStart, isoDate(day));
  return {
    ...budget,
    escalationsToday: escalationsDay === isoDate(day) ? budget.escalationsToday : 0,
    pace: paceOf(budget.escalationCap, budget.capUsd, daily, day),
  };
}

export interface BudgetOptions {
  now?: Date;
  /** Default: the scope of the tenant's AI calls. */
  scope?: SpendScope;
}

/** The budget of this month, made with the carried-over limits when it is the first read of the month. */
export const readBudget = (
  db: Database,
  tenantId: string,
  { now = new Date(), scope }: BudgetOptions = {},
): Promise<BudgetStatus> =>
  db.withTenant({ tenantId }, async (tx) => {
    const budget = await lockMonth(
      tx,
      tenantId,
      scope ?? (await aiScopeOf(tx, tenantId)),
      monthOf(today(now)),
    );
    return statusOf(tx, budget, now);
  });

export type EscalationGrant =
  | { granted: true; used: number; cap: number }
  | { granted: false; reason: EscalationRefusal; used: number; cap: number };

/**
 * Counts one escalation to `agent.chat.deep` when the budget allows it (§5.8): not at `capped`, only rule 3 at
 * `degraded`, and at most today's limit after the pacing guard, a hard total over all rules. The runner calls it once
 * per escalated turn, before the first deep step; a refused turn stays on the cheap tier.
 */
export const claimEscalation = (
  db: Database,
  tenantId: string,
  rule: EscalationRule,
  { now = new Date() }: { now?: Date } = {},
): Promise<EscalationGrant> =>
  db.withTenant({ tenantId }, async (tx) => {
    const budget = await lockMonth(
      tx,
      tenantId,
      await aiScopeOf(tx, tenantId),
      monthOf(today(now)),
    );
    const status = await statusOf(tx, budget, now);
    const used = status.escalationsToday;
    const cap = status.pace.cap;
    const refusal =
      mayEscalate(status.state, rule, status.scope) ?? (used >= cap ? 'daily_cap' : null);
    if (refusal) return { granted: false, reason: refusal, used, cap };
    await tx
      .update(ai_budgets)
      .set({ escalations_today: used + 1, escalations_day: isoDate(today(now)) })
      .where(eq(ai_budgets.id, budget.id));
    return { granted: true, used: used + 1, cap };
  });

/**
 * Sets the spend of this month (and, in the first days of a month, of the last one, whose late costs may still have
 * arrived) to the sum of `ai_usage.cost_usd`, and the state with it. Returns the changes, so the job can report drift.
 * Reaching an alert level here alerts like a call would.
 */
export const reconcileBudget = (
  db: Database,
  tenantId: string,
  { now = new Date() }: { now?: Date } = {},
): Promise<SpendChange[]> =>
  db.withTenant({ tenantId }, async (tx) => {
    const scope = await aiScopeOf(tx, tenantId);
    const day = today(now);
    const months = [monthOf(day)];
    // The last month too while its late costs may still arrive, when it has a row.
    const last = monthOf(addDays({ ...day, day: 1 }, -1));
    const [lastRow] = await tx
      .select({ id: ai_budgets.id })
      .from(ai_budgets)
      .where(and(eq(ai_budgets.scope, scope), eq(ai_budgets.period_start, last)));
    if (day.day <= LATE_COST_DAYS && lastRow) months.unshift(last);
    const changes: SpendChange[] = [];
    for (const periodStart of months) {
      // Locked before the sum: a call that commits meanwhile waits, then adds its cost to the new sum.
      const budget = await lockMonth(tx, tenantId, scope, periodStart);
      const created = cairoDate(ai_usage.created_at);
      const [sum] = await tx
        .select({ cost: sql<number>`coalesce(sum(${ai_usage.cost_usd}), 0)::float8` })
        .from(ai_usage)
        .where(
          and(
            gte(ai_usage.created_at, sql`${periodStart}::timestamptz - interval '1 day'`),
            sql`${created} >= ${periodStart}::date`,
            sql`${created} < (${periodStart}::date + interval '1 month')::date`,
          ),
        );
      changes.push(await setSpent(tx, tenantId, budget, sum?.cost ?? 0));
      if (periodStart === monthOf(day)) {
        // The pacing guard tells the owner once each time it trips (§8.2), keyed by the first day over pace.
        const { pace } = await statusOf(tx, budget, now);
        if (pace.daysOver > 0) {
          const since = isoDate(addDays(day, -pace.daysOver));
          await notifyOwners(tx, tenantId, [
            {
              kind: BUDGET_PACE_KIND,
              payload: { scope, since, escalation_cap: pace.cap },
              priority: 3,
              dedupeKey: `budget_pace:${scope}:${since}`,
            },
          ]);
        }
      }
    }
    return changes;
  });
