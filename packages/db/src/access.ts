// SPDX-License-Identifier: AGPL-3.0-only
// What each role may do with each table (02-architecture §9.2). Row-level security then limits the rows.
import type { ClientBase } from 'pg';
import { publishSynced, REPLICATION_ROLE, syncedTables } from './replication.js';
import { REPORTING_OWNER, REPORTING_ROLE } from './reporting.js';

type Right = 'SELECT' | 'INSERT' | 'UPDATE' | 'DELETE';
/** `dawwen_reporting_owner` reads for the views of reporting.ts, which add up rows and never show text. */
type Role = 'dawwen_app' | 'dawwen_auth' | 'dawwen_ops' | typeof REPORTING_OWNER;

const READ: Right[] = ['SELECT'];
const ADD: Right[] = ['SELECT', 'INSERT'];
const WRITE: Right[] = ['SELECT', 'INSERT', 'UPDATE'];
const ALL: Right[] = ['SELECT', 'INSERT', 'UPDATE', 'DELETE'];
const PURGE: Right[] = ['SELECT', 'DELETE'];

/**
 * Every table of the schema `public`. A table that is missing here fails `pnpm db:lint`.
 * `dawwen_app` has no access to sign-in data, and cannot delete what has a tombstone or an audit purpose.
 */
export const TABLE_ACCESS: Record<string, Partial<Record<Role, Right[]>>> = {
  // The nightly jobs list the tenants, then work on one at a time.
  tenants: {
    dawwen_app: ['SELECT', 'UPDATE'],
    dawwen_auth: ADD,
    dawwen_ops: READ,
    [REPORTING_OWNER]: READ,
  },
  users: { dawwen_app: ['SELECT', 'UPDATE'], dawwen_auth: WRITE },
  devices: { dawwen_app: WRITE, dawwen_auth: WRITE },
  auth_sessions: { dawwen_auth: ALL, dawwen_ops: PURGE },
  auth_passkeys: { dawwen_auth: ALL },
  auth_challenges: { dawwen_auth: WRITE, dawwen_ops: PURGE },
  auth_identities: { dawwen_auth: ALL },
  auth_verifications: { dawwen_auth: ALL, dawwen_ops: PURGE },
  user_settings: { dawwen_app: WRITE, dawwen_auth: ADD },
  idempotency_keys: { dawwen_app: WRITE, dawwen_auth: WRITE, dawwen_ops: PURGE },
  tenant_secrets: { dawwen_app: ALL },
  security_events: { dawwen_app: ADD, dawwen_auth: ['INSERT'], dawwen_ops: PURGE },
  // Commands write facts and their decisions, and forgetting is a soft delete. `retention.purge` and `person.erase`
  // (under `dawwen_ops`) delete them (§9.4.1, §9.6(c)).
  memory_facts: { dawwen_app: WRITE, dawwen_ops: PURGE },
  // Nobody changes the history. Undo adds the rights that it needs (T3.4-01).
  action_groups: { dawwen_app: ADD, dawwen_ops: ['SELECT', 'UPDATE', 'DELETE'] },
  action_log: { dawwen_app: ADD, dawwen_ops: ['SELECT', 'UPDATE', 'DELETE'] },
  // Written once per command and never changed, so a replay gets what the first upload got. The sweep moves `in_window`.
  sync_commands: { dawwen_app: ADD, dawwen_ops: ['SELECT', 'UPDATE'] },
  // Sign-up adds the Personal workspace (F4.1-AC1).
  workspaces: { dawwen_app: WRITE, dawwen_auth: ADD },
  // `person.erase` locks the person's row while it erases their memory (SELECT … FOR UPDATE needs UPDATE).
  people: { dawwen_app: WRITE, dawwen_ops: ['SELECT', 'UPDATE'] },
  person_workspaces: { dawwen_app: WRITE },
  // The server part of a merge of people and its undo (T4.4-07); the retention purges it after the undo window.
  person_merges: { dawwen_app: WRITE, dawwen_ops: PURGE },
  project_groups: { dawwen_app: WRITE },
  projects: { dawwen_app: WRITE },
  tags: { dawwen_app: WRITE },
  items: { dawwen_app: WRITE },
  item_tags: { dawwen_app: WRITE },
  // `person.erase` deletes the links of an erased person under `dawwen_ops` (§9.6(c) step 1).
  item_people: { dawwen_app: WRITE, dawwen_ops: PURGE },
  // Insert-only (§3.4 rule 7). The sweep moves `in_window`.
  // Insert-only for values: the app sets only the set-once `deleted_at` of an undo (§3.4 rule 7).
  item_postponements: { dawwen_app: WRITE, dawwen_ops: ['SELECT', 'UPDATE'] },
  item_field_locks: { dawwen_app: WRITE },
  item_occurrence_overrides: { dawwen_app: WRITE },
  // The Repo adds a row with every write that the search index follows; the rewrite after the commit deletes it. The
  // worker's sweep finds the tenants with marks as `dawwen_ops`, then rewrites them per tenant as `dawwen_app`.
  search_dirty: { dawwen_app: ALL, dawwen_ops: READ },
  // The sweep notes per tenant, as `dawwen_app`, when it last served it; it orders the tenants by it as `dawwen_ops`.
  search_sweeps: { dawwen_app: WRITE, dawwen_ops: READ },
  // Commands write captures; the server sets their state, the pipeline moves it (§2.5). The sweep moves `in_window`;
  // `retention.purge` deletes a capture 30 days after its soft delete (T0.5-11).
  captures: { dawwen_app: WRITE, dawwen_ops: ['SELECT', 'UPDATE', 'DELETE'] },
  // Commands write reminders; the worker fires them. They go with their item.
  reminders: { dawwen_app: WRITE, dawwen_ops: ['SELECT', 'UPDATE', 'DELETE'] },
  // The calendar sync worker writes accounts, calendars, events and links, and the disconnect deletes them within 24 h
  // (F4.6 Behavior 7). The sweep moves `in_window` of the events, and the window's end hard-deletes them (§9.4.1).
  calendar_accounts: { dawwen_app: ALL },
  calendars: { dawwen_app: ALL },
  calendar_events: { dawwen_app: ALL, dawwen_ops: ['SELECT', 'UPDATE', 'DELETE'] },
  calendar_links: { dawwen_app: ALL },
  // The worker writes notifications and their deliveries; the cleaning job empties the text and deletes old rows.
  notifications: { dawwen_app: WRITE, dawwen_ops: ['SELECT', 'UPDATE', 'DELETE'] },
  notification_deliveries: { dawwen_app: WRITE, dawwen_ops: PURGE },
  // Devices write sessions through the focus and timer commands; the worker auto-ends forgotten ones (F5.7). The sweep
  // moves `in_window`.
  focus_sessions: { dawwen_app: WRITE, dawwen_ops: ['SELECT', 'UPDATE'] },
  // The worker writes briefs, and `brief.markPlayed` what was heard (F5.2). The sweep moves `in_window`, and
  // `retention.apply` empties the script at 90 days (§9.4.1).
  briefs: { dawwen_app: WRITE, dawwen_ops: ['SELECT', 'UPDATE'] },
  // Cancelling a run clears `next_run_at`; the row goes when its rule goes.
  scheduled_runs: { dawwen_app: WRITE, dawwen_ops: PURGE },
  // The executor adds the handles of a conversation and never changes one (F3.2 Behavior 3a). `person.erase` and the
  // hard purge of an entity empty `entity_id` (§9.4.1 rule (a)); the purge of the conversation deletes the rows.
  agent_handles: { dawwen_app: ADD, dawwen_ops: ['SELECT', 'UPDATE', 'DELETE'] },
  // Insert-only (§3.4 rule 7): the commands add them and the server moves `status`; the sweep moves `in_window`, and
  // the purge of a capture deletes them. A trigger keeps every other column (migration 0028).
  extraction_reviews: { dawwen_app: WRITE, dawwen_ops: ['SELECT', 'UPDATE', 'DELETE'] },
  capture_requests: { dawwen_app: WRITE, dawwen_ops: ['SELECT', 'UPDATE', 'DELETE'] },
  // Derived from names on every write, also of the Personal workspace at sign-up. An old name is purged at `expires_at`.
  entity_aliases: { dawwen_app: ALL, dawwen_auth: ADD, dawwen_ops: PURGE },
  // Commands write the tenant's rows; the worker seeds the computed dates (T7.2-04) and refreshes the curated list of
  // the system tenant (T7.2-21). The sweep moves `in_window`.
  calendar_overrides: { dawwen_app: WRITE, dawwen_ops: WRITE },
  // Insert-only (§3.4 rule 7): the commands add them, the server sets `embedding_id` and `applied_at`, and the owner
  // deletes what was learned (F2.8). The sweep moves `in_window`; the purge of a transcript empties `context_snippet`.
  // A trigger keeps every other column (migration 0033).
  corrections: { dawwen_app: ALL, dawwen_ops: ['SELECT', 'UPDATE', 'DELETE'] },
  ai_model_catalog: { dawwen_app: READ, dawwen_ops: WRITE },
  // Going back to the default deletes the row.
  ai_task_config: { dawwen_app: ALL },
  // An update adds the cost that was not known at first.
  ai_usage: { dawwen_app: WRITE, dawwen_ops: PURGE, [REPORTING_OWNER]: READ },
  // Every call adds its cost and the agent counts its escalations; the worker job reconciles the sums every 15 minutes,
  // per tenant and as `dawwen_app`, since crossing a level writes a notification.
  ai_budgets: { dawwen_app: WRITE, [REPORTING_OWNER]: READ },
  // The rollup job lists the tenants as `dawwen_ops`, then writes each tenant's days as `dawwen_app`: it deletes a day's
  // rows and writes them again. The reconciliation writes rows of the system tenant the same way.
  ai_usage_rollups: { dawwen_app: ALL, dawwen_ops: PURGE, [REPORTING_OWNER]: READ },
  ai_cost_reconciliations: { dawwen_app: ALL, dawwen_ops: PURGE, [REPORTING_OWNER]: READ },
  // The worker rule of the security alert class adds alerts, counts repeats and moves its cursor (06-quality §8.3).
  security_alerts: { dawwen_app: WRITE, dawwen_ops: PURGE },
  security_alert_cursors: { dawwen_app: WRITE },
  security_alert_messages: { dawwen_app: WRITE, dawwen_ops: PURGE },
};

/** The rights on a table by role. PowerSync reads the tables that devices receive. */
export function accessOf(table: string): [role: string, rights: Right[]][] {
  const synced = syncedTables().some(({ name }) => name === table);
  return [
    ...Object.entries(TABLE_ACCESS[table] ?? {}),
    ...(synced ? [[REPLICATION_ROLE, READ] satisfies [string, Right[]]] : []),
  ];
}

/** Makes the rights equal to TABLE_ACCESS and the registry. Connect as `dawwen_owner`. */
export async function grantAccess(client: ClientBase): Promise<void> {
  const roles = `dawwen_app, dawwen_auth, dawwen_ops, ${REPLICATION_ROLE}, ${REPORTING_OWNER}, ${REPORTING_ROLE}`;
  const grants = Object.keys(TABLE_ACCESS).flatMap((table) =>
    accessOf(table).map(
      ([role, rights]) => `GRANT ${rights.join(', ')} ON public.${table} TO ${role};`,
    ),
  );
  // One transaction, so running services never see a moment without rights.
  await client.query('BEGIN');
  await client.query(`
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, ${roles};
    ${grants.join('\n')}
  `);
  await publishSynced(client);
  await client.query('COMMIT');
}
