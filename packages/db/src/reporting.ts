// SPDX-License-Identifier: AGPL-3.0-only
// What dashboards may read: aggregate views in the schema `reporting`, and nothing else (02-architecture §9.2,
// 06-quality §8.1). Grafana signs in as `dawwen_reporting`, which has no right on any table. The views belong to
// `dawwen_reporting_owner`, which nobody signs in as and which bypasses row-level security, so they read across tenants.
// It may read the tables of `public` that TABLE_ACCESS gives it (access.ts) and `pgboss.queue`.
// They are `security_barrier` and return ids, enums and numbers only, never text that a user wrote.
//
// The views are written here, not in a migration: a view keeps the columns it reads from being dropped or changed, which
// would make the next migration of Drizzle or of pg-boss fail. `migrate()` therefore drops them first and makes them
// again at the end, so they always match the tables.
import type { ClientBase } from 'pg';

export const REPORTING_SCHEMA = 'reporting';
/** Grafana's data source (02 §8.1.1). */
export const REPORTING_ROLE = 'dawwen_reporting';
/** Owns the views. `dawwen_owner` may only become it (roles.sql), to make them. */
export const REPORTING_OWNER = 'dawwen_reporting_owner';

/**
 * The views by name, with their query. Columns of 06-quality §8.1. Days are those of Cairo, like the budgets.
 * Not here yet: `pipeline_stage_stats` needs the stage history of captures (F1.x); it comes with its table.
 */
export const REPORTING_VIEWS: Readonly<Record<string, string>> = {
  // AI use per tenant, day, task and model. No workspace yet: `ai_usage` does not record one.
  ai_usage_daily: `
    SELECT u.tenant_id, t.synthetic,
        (u.created_at AT TIME ZONE 'Africa/Cairo')::date AS day,
        u.task_key, u.served_model AS model,
        count(*)::integer AS calls,
        (count(*) FILTER (WHERE u.status = 'failed'))::integer AS failed,
        (count(*) FILTER (WHERE u.status = 'cancelled'))::integer AS cancelled,
        (count(*) FILTER (WHERE u.fallback_depth > 0 AND NOT u.hedged))::integer AS fallbacks,
        (count(*) FILTER (WHERE u.hedged))::integer AS hedged,
        coalesce(sum(u.input_tokens), 0)::bigint AS input_tokens,
        coalesce(sum(u.cached_tokens), 0)::bigint AS cached_tokens,
        coalesce(sum(u.output_tokens), 0)::bigint AS output_tokens,
        coalesce(sum(u.reasoning_tokens), 0)::bigint AS reasoning_tokens,
        coalesce(sum(u.audio_seconds), 0)::double precision AS audio_seconds,
        coalesce(sum(u.cost_usd), 0)::numeric(14, 6) AS cost_usd,
        (count(*) FILTER (WHERE u.cost_usd IS NULL))::integer AS cost_unknown,
        (percentile_cont(0.5) WITHIN GROUP (ORDER BY u.latency_ms))::integer AS latency_p50_ms,
        (percentile_cont(0.95) WITHIN GROUP (ORDER BY u.latency_ms))::integer AS latency_p95_ms
      FROM public.ai_usage u JOIN public.tenants t ON t.id = u.tenant_id
      GROUP BY u.tenant_id, t.synthetic, day, u.task_key, u.served_model`,
  // The cap and spend of this month in Cairo, per tenant and scope; the cost dashboard reads the `ops` line here too.
  ai_budgets_current: `
    SELECT b.tenant_id, t.synthetic, b.scope, b.period_start, b.cap_usd, b.spent_usd, b.state,
        CASE WHEN b.cap_usd > 0 THEN (b.spent_usd / b.cap_usd)::double precision END AS spent_ratio,
        CASE WHEN b.escalations_day = (now() AT TIME ZONE 'Africa/Cairo')::date THEN b.escalations_today ELSE 0 END
          AS escalations_today,
        b.escalation_cap, b.updated_at
      FROM public.ai_budgets b JOIN public.tenants t ON t.id = b.tenant_id
      WHERE b.period_start = date_trunc('month', now() AT TIME ZONE 'Africa/Cairo')::date`,
  // The counts that pg-boss keeps per queue; never the jobs, whose data has ids.
  queue_stats: `
    SELECT name AS queue, policy, dead_letter,
        queued_count, ready_count, deferred_count, blocked_count, active_count, failed_count, total_count,
        ready_oldest_seconds, paused_on IS NOT NULL AS paused, monitor_on AS counted_at
      FROM pgboss.queue`,
};

/** Removes the views before migrations change the tables under them. Connect as `dawwen_owner`. */
export async function dropReports(client: ClientBase): Promise<void> {
  await client.query(`DROP SCHEMA IF EXISTS ${REPORTING_SCHEMA} CASCADE`);
}

/** Makes the schema, the views and their rights equal to this file, in one transaction. Connect as `dawwen_owner`. */
export async function createReports(client: ClientBase): Promise<void> {
  await client.query('BEGIN');
  try {
    await client.query(`
      DROP SCHEMA IF EXISTS ${REPORTING_SCHEMA} CASCADE;
      CREATE SCHEMA ${REPORTING_SCHEMA};
      REVOKE ALL ON SCHEMA ${REPORTING_SCHEMA} FROM PUBLIC;
      -- The owner of the views makes them, so they are its own; then it may create nothing more.
      GRANT CREATE, USAGE ON SCHEMA ${REPORTING_SCHEMA} TO ${REPORTING_OWNER};
      GRANT USAGE ON SCHEMA pgboss TO ${REPORTING_OWNER};
      GRANT SELECT ON pgboss.queue TO ${REPORTING_OWNER};
      SET LOCAL ROLE ${REPORTING_OWNER};
      ${Object.entries(REPORTING_VIEWS)
        .map(
          ([name, query]) =>
            `CREATE VIEW ${REPORTING_SCHEMA}.${name} WITH (security_barrier) AS ${query};`,
        )
        .join('\n')}
      GRANT SELECT ON ALL TABLES IN SCHEMA ${REPORTING_SCHEMA} TO ${REPORTING_ROLE};
      RESET ROLE;
      REVOKE CREATE ON SCHEMA ${REPORTING_SCHEMA} FROM ${REPORTING_OWNER};
      GRANT USAGE ON SCHEMA ${REPORTING_SCHEMA} TO ${REPORTING_ROLE};
    `);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}
