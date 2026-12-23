-- SPDX-License-Identifier: AGPL-3.0-only
-- The public passwords of local development and tests. The roles themselves come from infra/postgres/image/roles.sql:
-- tests run both files (packages/testing), the development database gets the same values from
-- infra/compose/.env.example and compose.dev.yml.
ALTER ROLE dawwen_owner PASSWORD 'dawwen_owner';
ALTER ROLE dawwen_app PASSWORD 'dawwen_app';
ALTER ROLE dawwen_auth PASSWORD 'dawwen_auth';
ALTER ROLE dawwen_ops PASSWORD 'dawwen_ops';
ALTER ROLE dawwen_reporting PASSWORD 'dawwen_reporting';
ALTER ROLE powersync_repl PASSWORD 'powersync_repl';
ALTER ROLE powersync_storage PASSWORD 'powersync_storage';
