-- SPDX-License-Identifier: AGPL-3.0-only
-- Roles and extensions for local development and tests; the passwords are public. Production gets its own roles
-- (T0.6-04). The rights of each role are defined in docs/plan/02-architecture.md §9.2.
CREATE ROLE dawwen_owner LOGIN PASSWORD 'dawwen_owner';
CREATE ROLE dawwen_app LOGIN PASSWORD 'dawwen_app';

DO $$
BEGIN
  EXECUTE format('ALTER DATABASE %I OWNER TO dawwen_owner', current_database());
END
$$;

CREATE EXTENSION vector;
CREATE EXTENSION pg_trgm;
CREATE EXTENSION citext;
CREATE EXTENSION pgcrypto;
