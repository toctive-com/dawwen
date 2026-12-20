// SPDX-License-Identifier: AGPL-3.0-only
// What each role may do with each table (02-architecture §9.2). Row-level security then limits the rows.
import type { ClientBase } from 'pg';

type Right = 'SELECT' | 'INSERT' | 'UPDATE' | 'DELETE';
type Role = 'dawwen_app' | 'dawwen_auth' | 'dawwen_ops';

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
  tenants: { dawwen_app: ['SELECT', 'UPDATE'], dawwen_auth: ADD },
  users: { dawwen_app: ['SELECT', 'UPDATE'], dawwen_auth: WRITE },
  devices: { dawwen_app: WRITE, dawwen_auth: WRITE },
  auth_sessions: { dawwen_auth: ALL, dawwen_ops: PURGE },
  auth_passkeys: { dawwen_auth: ALL },
  auth_identities: { dawwen_auth: ALL },
  auth_verifications: { dawwen_auth: ALL, dawwen_ops: PURGE },
  user_settings: { dawwen_app: WRITE, dawwen_auth: ADD },
  idempotency_keys: { dawwen_app: WRITE, dawwen_auth: WRITE, dawwen_ops: PURGE },
  tenant_secrets: { dawwen_app: ALL },
  security_events: { dawwen_app: ADD, dawwen_auth: ['INSERT'], dawwen_ops: PURGE },
  // Nobody changes the history. Undo adds the rights that it needs (T3.4-01).
  action_groups: { dawwen_app: ADD, dawwen_ops: ['SELECT', 'UPDATE', 'DELETE'] },
  action_log: { dawwen_app: ADD, dawwen_ops: ['SELECT', 'UPDATE', 'DELETE'] },
  workspaces: { dawwen_app: WRITE, dawwen_auth: READ },
  ai_model_catalog: { dawwen_app: READ, dawwen_ops: WRITE },
  // Going back to the default deletes the row.
  ai_task_config: { dawwen_app: ALL },
  // An update adds the cost that was not known at first.
  ai_usage: { dawwen_app: WRITE, dawwen_ops: PURGE },
};

/** Makes the rights equal to TABLE_ACCESS. Connect as `dawwen_owner`. */
export async function grantAccess(client: ClientBase): Promise<void> {
  const roles = 'dawwen_app, dawwen_auth, dawwen_ops';
  const grants = Object.entries(TABLE_ACCESS).flatMap(([table, access]) =>
    Object.entries(access).map(
      ([role, rights]) => `GRANT ${rights.join(', ')} ON public.${table} TO ${role};`,
    ),
  );
  // One transaction, so running services never see a moment without rights.
  await client.query(`
    BEGIN;
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, ${roles};
    ${grants.join('\n')}
    COMMIT;
  `);
}
