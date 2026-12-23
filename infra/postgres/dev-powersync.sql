-- SPDX-License-Identifier: AGPL-3.0-only
-- The storage database of PowerSync for local development, after dev-init.sql; the password is public. A file of its
-- own because tests run dev-init.sql in one transaction, where CREATE DATABASE is not allowed. Production: T0.5-05.
CREATE ROLE powersync_storage LOGIN PASSWORD 'powersync_storage';
CREATE DATABASE powersync_storage OWNER powersync_storage;
