-- SPDX-License-Identifier: AGPL-3.0-only
-- The roles and extensions of the Dawwen database, as in the table of 02-architecture §9.2. Safe to run again: it makes
-- the attributes of each role equal to this file. Passwords are not here: dawwen-roles sets them in the container,
-- infra/postgres/dev-init.sql for development and tests. Grants on tables come from the migrations
-- (packages/db/src/access.ts), so no role gets any here, and no role is a member of another (db:lint checks it), except
-- the one membership below that makes the views of dashboards.
CREATE OR REPLACE FUNCTION pg_temp.ensure_role(name text, attributes text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = name) THEN
    EXECUTE format('CREATE ROLE %I', name);
  END IF;
  EXECUTE format(
    'ALTER ROLE %I NOSUPERUSER NOCREATEDB NOCREATEROLE %s',
    name,
    attributes
  );
END
$$;

-- Owns the schema and runs the migrations: only the `migrate` service signs in as it.
SELECT pg_temp.ensure_role('dawwen_owner', 'LOGIN NOREPLICATION NOBYPASSRLS');
-- The API and the worker: rows of the current tenant only.
SELECT pg_temp.ensure_role('dawwen_app', 'LOGIN NOREPLICATION NOBYPASSRLS');
-- The sign-in module of the API.
SELECT pg_temp.ensure_role('dawwen_auth', 'LOGIN NOREPLICATION NOBYPASSRLS');
-- Nightly jobs: retention, deletion, the AI model catalog.
SELECT pg_temp.ensure_role('dawwen_ops', 'LOGIN NOREPLICATION NOBYPASSRLS');
-- Owns the resolve_* functions; nobody signs in as it.
SELECT pg_temp.ensure_role('dawwen_routing', 'NOLOGIN NOREPLICATION NOBYPASSRLS');
-- Dashboards: reads only the views of the schema `reporting` (T0.8-15).
SELECT pg_temp.ensure_role('dawwen_reporting', 'LOGIN NOREPLICATION NOBYPASSRLS');
-- Owns those views, so they can read across tenants; the only role that bypasses row-level security. Nobody signs in as it.
SELECT pg_temp.ensure_role('dawwen_reporting_owner', 'NOLOGIN NOREPLICATION BYPASSRLS');
-- PowerSync reads the changes of the synced tables.
SELECT pg_temp.ensure_role('powersync_repl', 'LOGIN REPLICATION NOBYPASSRLS');
-- PowerSync's own database, powersync_storage (created by dawwen-roles).
SELECT pg_temp.ensure_role('powersync_storage', 'LOGIN NOREPLICATION NOBYPASSRLS');

-- `migrate` makes the views of the schema `reporting` as their owner (packages/db/src/reporting.ts). dawwen_owner may
-- therefore become dawwen_reporting_owner, but does not inherit its rights; role attributes such as BYPASSRLS are never
-- inherited, and as the owner of the tables dawwen_owner reads every row already.
GRANT dawwen_reporting_owner TO dawwen_owner WITH INHERIT FALSE, SET TRUE;

DO $$
BEGIN
  EXECUTE format('ALTER DATABASE %I OWNER TO dawwen_owner', current_database());
END
$$;

CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
