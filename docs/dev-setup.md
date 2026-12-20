# Development setup

You need:

- Node 26
- pnpm: `npm install --global pnpm`; it switches to the version this repository pins
- Docker with Compose

Xcode, Android Studio and Rust are only needed for native builds, not for the steps below.

## Start

```sh
pnpm install
pnpm dev
```

`pnpm dev` does everything in order, and you can run it again at any time:

1. Creates `apps/*/.env` from `.env.example` where it is missing. It never changes an existing file.
2. Starts Postgres in Docker and waits until it is ready.
3. Migrates the database and adds sample data: one made-up account with three workspaces.
4. Starts the API, the worker and the web app, and rebuilds them when you change code.

| What     | Address                                                                |
| -------- | ---------------------------------------------------------------------- |
| Web app  | http://localhost:8081                                                  |
| API      | http://localhost:8080/healthz                                          |
| Postgres | `postgres://postgres:postgres@localhost:54329/dawwen` (administrator)  |

AI is faked by default (`AI_FAKE=1`), so nothing needs a key or costs money.

## Commands

| Command           | What it does                                          |
| ----------------- | ----------------------------------------------------- |
| `pnpm db:migrate` | Migrates the development database and loads the AI models |
| `pnpm db:lint` | Checks that every table is isolated by tenant |
| `pnpm ai:catalog` | Updates the list of AI models ([how models are chosen](ai-models.md)) |
| `pnpm db:seed` | Adds the sample data again and keeps your changes |
| `pnpm sync:config` | Writes the sync rules and the tables on devices after a change to the schema |
| `pnpm i18n` | Checks the interface texts and generates their types |
| `pnpm dev:stop`   | Stops Postgres and keeps the data                     |
| `pnpm dev:reset`  | Removes Postgres **and deletes its data**             |

## Database roles

The API and the worker connect as `dawwen_app`, which cannot change the schema and sees only the rows of the current tenant. Only migrations use `dawwen_owner`.
Tests use the same roles, from `infra/postgres/dev-init.sql`. After a change to that file, run `pnpm dev:reset`:
Postgres reads it only when it creates the database.

## Change the database schema

1. Edit the tables in `packages/db/src/schema/`. The value sets of enums are in `packages/core/src/enums.ts`.
2. Run `pnpm --filter @dawwen/db generate --name <what-changes>`. It writes a migration to `packages/db/migrations/`.
   For triggers and data, add `--custom` and write the SQL yourself.
   A new table needs `tenant_id`, a policy from `schema/policies.ts`, foreign keys that start with the tenant, and an
   entry in `packages/db/src/access.ts` with the rights of each role.
   With `sync` in `packages/db/src/registry.ts`, the rows also go to the devices of their user or tenant.
3. Run `pnpm sync:config`. It writes the streams of PowerSync (`infra/powersync/sync.yaml`) and the tables of the
   database on devices (`packages/sync/src/client/synced-tables.gen.ts`).
4. Run `pnpm db:migrate`, then `pnpm db:lint`. The migration also lets PowerSync read the tables for devices.

Never edit a migration that is already on `main`: add a new one. A test fails when a schema change has no migration.

### Remove something from the schema

During a deployment, after a rollback and on phones that nobody updated, old code still uses the old schema. So a
release only adds. `pnpm check:migrations` fails for everything else: removed or renamed tables and columns, new rules
for existing data, and columns that devices do not receive any more.

1. First release: add the new column or table, fill it, and write both the old and the new one.
2. When nothing reads the old one any more, and at least two releases of the phone apps have the change: remove it in a
   pull request with the label `contract`. The label says that a person checked this. Add it, then run the check again.

If the old code never used the part that you change, such as a column that was added this week, the label is also right.

## Problems

- **Port 8081 is in use:** set the variable `RCT_METRO_PORT` to another port, for example `8090`, before `pnpm dev`.
- **Port 8080 is in use:** set `PORT` in `apps/api/.env`, and `EXPO_PUBLIC_API_URL` in `apps/mobile/.env` to match.
- **The worker does not start, or cannot connect to the database:** compare `DATABASE_URL` and `OPS_DATABASE_URL` in `apps/worker/.env` with
  `apps/worker/.env.example`.

## Not there yet

People, projects and notes join the sample data with their tables. The object store and the sync service follow after
their trials (SPIKE-07, SPIKE-02).
