# Sync

Dawwen works offline. Every device has its own SQLite database, changes it at once, and sends what it did to the server
when it can. The server decides, and PowerSync brings its rows back to every device of the user. This page says how,
which rules hold, and what to do when you add a table or a command. The decisions are in
[02-architecture](plan/02-architecture.md) §3.3 (PowerSync, ADR-03) and §3.4 (commands, ADR-15, D-072).

## The way of a change

```text
device                                   server
──────                                   ──────
issueCommand()                           POST /v1/sync/upload
  ├─ changes the local rows                ├─ access token, X-Dawwen-Build (426 when too old)
  ├─ local_action_log (for undo)           └─ applyUpload(): one transaction of the tenant
  └─ client_commands (the outbox)               └─ each command in a savepoint:
        │                                          resolveUpload() → runCommand() → sync_commands
        └── upload connector ── batch ≤ 50 ──►      (applied, reconciled or rejected)
                                                     │
local rows replaced  ◄── PowerSync stream ◄── publication `powersync` ◄── the rows it wrote
```

1. **On the device** a screen calls `issueCommand()` of `@dawwen/core`. In one local transaction it runs the command
   against the local `Repo`, keeps the old values in `local_action_log`, and adds one row to `client_commands`: `id`,
   `name`, `v`, `args`, `client_seq`, `issued_at`, `device_id`, `build_id`. The screen shows the change at once.
2. **The upload connector** (`createUploader()` of `@dawwen/sync/client`) sends the rows of `client_commands` to
   `POST /v1/sync/upload`, at most 50 in `client_seq` order and never half a transaction, and drops the other row changes
   of the same transaction: they were only the local effect.
   [The API guide](api.md#sync-upload) has the request and the answer.
3. **The server** checks the access token, then the build of the app (`X-Dawwen-Build`, `MIN_CLIENT_BUILD_*`; too old is
   `426 E_CLIENT_TOO_OLD` before any command runs). `applyUpload()` of `@dawwen/sync/server` runs the batch in one
   transaction under row-level security, and each command in its own savepoint. `resolveUpload()` of `@dawwen/core`
   finds the command, upcasts old arguments to the current `v`, and refuses unknown commands, commands that are not
   `clientCallable` and columns that only the server sets; the command checks its arguments when it runs. Then the same `core` command runs again,
   on Postgres, through `runCommand()` of `@dawwen/db`, which also writes `action_groups` and `action_log`.
4. **The outcome** of each command is a row of `sync_commands`: `applied`, `reconciled` (the server kept its own row
   and says which in `id_remap`) or `rejected` with an error code. A repeated upload gets the stored outcome.
5. **PowerSync** reads the changes of the published tables from Postgres and sends them to the devices of the user or
   the tenant (`infra/powersync/sync.yaml`). They replace the local values once the device has nothing left to upload.

Nothing on a device writes the history (`action_groups`, `action_log`) or a column that the server owns: devices
receive those.

## The rules

The 14 rules of 02-architecture §3.4, and rule 15 on old apps. "Waits" names the task that brings what is missing.

| #   | Rule                                                                                                                                                                                                                                                   | In the code                                                                                                                 | State                                                                                                                                                                                                                                                                              |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **Ids come from the device.** A command carries the UUIDv7 of every row it creates, so later commands can name it offline. A command is known by its own id.                                                                                           | `args` of `defineCommand`; `createIdGenerator()` of `core/ids.ts`                                                           | Done                                                                                                                                                                                                                                                                               |
| 2   | **Last writer wins per field, in the order the server receives them.** An update carries only the fields that changed. The server stamps `updated_at`.                                                                                                 | `update()` of the `Repo` writes only changed values                                                                         | Done                                                                                                                                                                                                                                                                               |
| 3   | **The registry is the allow-list.** Only `clientCallable` commands of `offline-inventory.ts`, with valid arguments, and never a server-owned column.                                                                                                   | `resolveUpload()`, `serverOwnedColumns()`, `pnpm check:commands`                                                            | Done                                                                                                                                                                                                                                                                               |
| 4   | **Invariants on the current state of the server**, inside the transaction. Outcome `applied`, `reconciled` or `rejected`.                                                                                                                              | `run` of each command, `lock()`; `applyUpload()`                                                                            | Done. The `sync_rejected` notification waits for notifications (T3.7-14)                                                                                                                                                                                                           |
| 5   | **Deletes are soft** (`deleted_at`). Delete wins over a concurrent edit; the edit stays in `action_log`.                                                                                                                                               | `deleted_at` columns, retention `tombstone` in `registry.ts`                                                                | Done for `workspaces`; each table with its migration                                                                                                                                                                                                                               |
| 6   | **A person beats a machine.** A user's edit locks its fields (`item_field_locks`); the pipeline and the agent then only suggest.                                                                                                                       | —                                                                                                                           | Waits for items (M1, T4.2-01)                                                                                                                                                                                                                                                      |
| 7   | **Append-only where history matters.** Only set-once columns (`deleted_at`, `confirmed_at`) change.                                                                                                                                                    | The rights of `access.ts` (no `UPDATE` or `DELETE` for `dawwen_app`)                                                        | Done for the history tables; each new table with its migration                                                                                                                                                                                                                     |
| 8   | **Order by fractional `sort_key`**, so two reorders meet without renumbering.                                                                                                                                                                          | `sortKey()` column                                                                                                          | Done for `workspaces`                                                                                                                                                                                                                                                              |
| 9   | **Long text is last writer wins** in v1; old versions stay in `action_log.before` for 90 days.                                                                                                                                                         | `action_log`, retention                                                                                                     | Done; items arrive in M1                                                                                                                                                                                                                                                           |
| 10  | **Uploads are idempotent.** The stored outcome answers a repeated command, so a crash between commit and answer is harmless.                                                                                                                           | `sync_commands`, `applyUpload()`                                                                                            | Done                                                                                                                                                                                                                                                                               |
| 11  | **Natural keys have a merge policy:** `deterministic_id` (the key gives the id), `upsert_remap` (the server keeps its row and answers `id_remap`), or `reject`.                                                                                        | `merge` in `registry.ts`, `NATURAL_KEYS` of `@dawwen/db`, `remapIds()`; `applyRemap()` of `@dawwen/sync/client`             | Done. The server rewrites the later commands of the device; the device moves its row to the server's id and rewrites its local tables                                                                                                                                              |
| 12  | **Intents, not state.** A device asks (`review.decide`, `capture.reprocess`, …) and the server changes the state it owns.                                                                                                                              | —                                                                                                                           | Each intent with its feature (M1 and later)                                                                                                                                                                                                                                        |
| 13  | **Only the server writes the history.** `source` and the actor come from the session, never from the request. Undo is a command whose inverse the server computes.                                                                                     | `runCommand()`; `local_action_log` on the device                                                                            | Done; `actions.undo` waits for T3.4-01                                                                                                                                                                                                                                             |
| 14  | **A refusal undoes only its command** (savepoint). A command that needs a row of a refused command is refused with `E_DEPENDENCY_REJECTED` and the root's id and code.                                                                                 | `applyUpload()`                                                                                                             | Done                                                                                                                                                                                                                                                                               |
| 15  | **Old apps keep working.** Arguments only grow; anything else needs a new `v` and an `upcast`. An app below `MIN_CLIENT_BUILD_*` gets `426`. A command refused because app and server do not fit is kept on the device and sent again after an update. | `upcast` in the registry, `client-commands.json` and its CI check, `ClientBuildGuard`, `keepRejected()`, `replayRejected()` | Server done, on the upload and on `GET /v1/sync/token`. Done on the device too: `settleOutcomes()` keeps such a command in `local_rejected_commands`, `SyncClient.replayRejected()` queues it again at the next start. The banner and the "N تعديلات مستنية تحديث" row for T0.5-10 |

The conflict matrix (T0.5-09) runs every rule with two devices of one user and a pipeline writer: see
[Try it](#try-it). A rule that needs a table of a later milestone is a `todo` there that names the task bringing it.

## What reaches a device

`packages/db/src/registry.ts` decides, table by table. Only a table with `sync` leaves the server:

- `bucket`: `user` sends the rows of the user (`user_id` = the token's `sub`), `tenant` the rows of the tenant. Both
  filter on the `tenant_id` of the token too, so another tenant's rows never reach a device.
- `direction`: `both` when devices change it through commands, `down` when they only read it.
- `serverOwned`: columns that no command from a device may set; `'all'` for tables that only the server writes.
- `window`: only rows with `in_window` are on devices. The writing command sets it with `core/sync/window.ts`, and the
  nightly job `sync.window_sweep` (03:30 Africa/Cairo) moves it when a row ages out or comes in.
- `onlyOnServer`: columns that never leave the server. `rows`: only rows with these values.

Stream filters use only the row's own columns and the claims of the token: no joins and no `now()`. The token comes
from `GET /v1/sync/token` with `aud=powersync` (02 §3.3, §4.2, [the API guide](api.md#sync-token)); PowerSync refuses
the API's own tokens. How PowerSync
runs, its pools, keys and nightly `compact` are in [infra](infra.md#powersync).

## On the device

`@dawwen/sync/client` is the device half, the same on every platform; only opening the database differs.

- **`SyncClient`** takes PowerSync's database with `APP_SCHEMA`, the API (`SyncApi`: token and upload), the PowerSync
  address, the session, the device id and the build. `write(command, args)` runs `issueCommand()` in one local
  transaction on `createDeviceRepo()`, which checks every row with `DEVICE_ROWS` of `@dawwen/core` (the views have no
  constraints, §3.4.2). `connect()` opens the stream: the token is fetched again a minute before it expires, a `426`
  sets `updateRequired` and keeps the queue. `status$` has `connected`, `hasSynced`, `pending` (commands in the queue),
  `kept` (refused for this build) and `updateRequired`.
- **After an upload** `settleOutcomes()` handles each answer: a `reconciled` one with `id_remap` moves the local row to
  the server's id (`applyRemap()`); a `rejected` one drops its `local_action_log` rows, and PowerSync puts the server's
  row back at the next checkpoint, so the local effect is undone without code of ours. Refusals that only a newer app
  can fix are kept (rule 15).
- **Screens** read with `useQuery` and write with `useSyncClient().write()`, below `SyncProvider`. Local-only tables:
  `local_action_log`, `local_rejected_commands`, `local_id_remap` and `local_counters` (the next `client_seq`).
- **The app** (`apps/mobile/src/sync/`) starts one client per signed-in user and closes it at sign-out; the rows stay on
  the device. The web app and the desktop app use `@powersync/web` with one database per user (`dawwen-<user id>.db`)
  and the worker that `powersync-web copy-assets` puts into `public/@powersync/` before every build. They stream over a
  WebSocket: over HTTP, WebKit never notices that PowerSync reset the stream, and would not connect again after a
  restart of PowerSync ([SPIKE-01](spikes/SPIKE-01.md#what-was-tested)); the proxy in front of PowerSync must pass
  WebSocket upgrades, which Coolify's Traefik and Caddy do by default, and `connect-src` must name the `wss:` address
  as well, because WebKit does not let an `https:` source cover it. Phones have no sync yet: the React Native SDK, its
  SQLite and SQLCipher come with the device leg of SPIKE-01.
- **Web and desktop storage** (`src/sync/database.ts`, T0.5-13):
  - **OPFS** where the browser has it (PowerSync's `SimpleOpfsVFS`: the database and its journal as two files,
    `powersync/dawwen-<user id>.db/database` and `…/journal` in the origin private file system, held by a dedicated
    worker). It needs no cross-origin isolation, so no
    `Cross-Origin-Opener-Policy` or `-Embedder-Policy` header and no change of the CSP beyond `worker-src 'self'`.
  - **IndexedDB** (`IDBBatchAtomicVFS`) where OPFS is missing or refused: private windows of Firefox and Safari, and the
    desktop app on Linux. A database never moves, because a new one would start empty and lose the commands that wait
    for upload: at each start the app looks for the file in OPFS first (where an empty one in IndexedDB may sit beside
    it, after a start on which OPFS failed), then in IndexedDB (opening the name without creating it where
    `indexedDB.databases()` is missing, Firefox before 126). Neither store is encrypted (F0.5).
  - **Several tabs** share one database. PowerSync's default runs it and the one stream of all tabs in a shared worker;
    where PowerSync does not use one (Safari, browsers on phones), each tab opens the file in turn under navigator
    locks, and one tab at a time streams. A choice in one tab shows in the other without the server
    (`e2e/sync.spec.ts`). That test runs the shared-worker path in all three engines, Playwright's WebKit included
    (it has no `window.safari`); the path of real Safari is on the owner's checklist of SPIKE-01.
  - The app asks for `navigator.storage.persist()` once per device, also on the desktop (Firefox shows the question; Chromium decides
    alone), so the browser does not drop the database under storage pressure.
  - **Safari** deletes all script-written storage of a site, OPFS and IndexedDB included, after 7 days of Safari use
    without a visit to it (WebKit's tracking prevention, checked 2026-12). A web app on the Home Screen or in the Dock
    has its own count; `persist()` is not known to change the rule. The home screen warns Safari in a tab and points to
    those and the desktop app (`src/storage-notice.tsx`), until the user hides it.
  - **The desktop app** opens the database without a shared worker: it has one window, and WebKitGTK refuses the
    `import()` of PowerSync's parts inside a shared worker on `tauri://localhost`. Where the file lies:
    [docs/desktop.md](desktop.md#sync).
- **Theme and language** are `user_settings.theme` and `user_settings.locale`: a change on one device reaches the others.
  The device keeps the last value only for the first paint (`device-theme.ts`, `device-locale.ts`). A new language also
  sets `devices.locale` through `PATCH /v1/devices/current` ([API](api.md#device-language)), and so does taking the
  account's language. A refused send is tried again with a growing pause, at once when the stream is back, and after a
  reload (`src/sync/device-language.ts`).

## Add a synced table

1. Write the table in `packages/db/src/schema/` with `tenant_id`, the tenant policy and foreign keys that start with the
   tenant ([dev setup](dev-setup.md#change-the-database-schema)). Keep `user_id` on child tables of a `user` bucket:
   a stream cannot join its parent.
2. Give it an entry in `registry.ts` with `sync`. Name every column that a device must not set in `serverOwned`, and
   every column that must not leave the server in `onlyOnServer`. Decide `merge` if it has a natural key, and add the
   key to `NATURAL_KEYS` for `upsert_remap`.
3. Add its rights to `TABLE_ACCESS` in `access.ts`. PowerSync's right and policy follow from the registry.
4. Run `pnpm --filter @dawwen/db generate --name <what>`, then `pnpm sync:config`. It writes `infra/powersync/sync.yaml`
   and `packages/sync/src/client/synced-tables.gen.ts`; `pnpm check:sync` fails in CI when you forget it.
5. Run `pnpm db:migrate` and `pnpm db:lint`. Every migration run makes the publication `powersync` and a policy
   `replication` for each synced table. Without that policy PowerSync would copy the table as empty, with only a
   warning, and devices would then delete their rows (SPIKE-02); `db:lint` and a test catch it.
6. Restart PowerSync: `pnpm dev:services powersync`.

**A change of the streams makes every device download all its data again.** Ship it with a release, never on the side.
Columns are typed for SQLite by 02 §3.4.2: text, integer or real; JSON and arrays arrive as text.

## Add a command that runs offline

[Commands](commands.md) says how to write one. For sync, in addition:

- Set `clientCallable: true` and add it to `OFFLINE_INVENTORY` of `packages/core/src/commands/offline-inventory.ts` with
  its milestone and task. Only commands with an offline story belong there: each costs a second implementation, tests
  on both sides and support for old apps.
- Declare in `touches` every column it writes. `resolveUpload()` refuses a command whose arguments would set a
  server-owned column, so keep those out of `args`.
- Ids of new rows come from `args`. A create in an `upsert_remap` table creates only that row (rule 11).
- Run `pnpm command-schemas`. Its arguments are now a public interface ([rule 15](#the-rules)).
- Test it on both sides: the contract suite of `@dawwen/core/contract` runs it on the device `Repo` and on Postgres,
  and `apply.integration.test.ts` shows how an upload is tested.
- Give it an entry in `apps/api/src/security/testing/commands.ts`: arguments that the server applies, and either an
  attack that names another tenant's rows wherever it takes an id, or `noIds` saying why it takes none. The command
  fuzz (`apps/api/src/security/command-fuzz.integration.test.ts`) fails until the entry is there, then sends the command
  with malformed arguments, foreign ids, every server-owned column, oversized and deeply nested payloads and replayed
  ids.
- If it creates, changes or deletes rows that devices hold, add its case to the conflict matrix
  (`apps/api/src/sync/conflict-matrix.integration.test.ts`) and turn the matching `todo` into a test.

Online-only commands (`stepUp`, erasure, export, credentials, everything the pipeline and the agent do) are never
`clientCallable`; they run through the API or the worker.

## If PowerSync fails on the web or the desktop

SPIKE-01 tests PowerSync on every platform. If its web or Tauri leg is a no-go, phones keep PowerSync and only the web
and the desktop app change (02 §3.3, conditional tasks T0.5-23 and T0.5-24):

- The same `Repo`, `client_commands` outbox, local tables and upload connector stay. Only the half that brings rows down
  is replaced.
- A wa-sqlite `SqlDriver` (OPFS or IndexedDB) sits under the same client `Repo`, so there are still two `Repo`s: the
  device's and the server's.
- `GET /v1/sync/pull` on the API sends changes from a checkpoint, with the bucket, window and column rules generated from
  the same registry, under `withTenant`. A device replaces its optimistic rows when the checkpoint that covers its
  uploads arrives.
- The contract suite and the conflict matrix run on that driver too.

Electric with TanStack DB was rejected: it would need a third `Repo` and a different outbox. A no-go of PowerSync on
the phones is outside this plan and reopens ADR-03. Code only through `useQuery`, `db.write(command)` and `status$` of
`sync/client`, so a screen does not notice the difference.

## Not there yet

- **Sync on phones** (T0.5-07, with the device leg of SPIKE-01): `@powersync/react-native` with op-sqlite, and SQLCipher
  (T0.5-12). Until then each phone keeps its own theme and language.
- **The desktop app on macOS and Windows** has not run sync yet: the owner's checklist of
  [SPIKE-01](spikes/SPIKE-01.md#checklist-for-the-owner).
- **The status indicator and the "update required" banner** (T0.5-10) and the sync counters (T0.5-14). The conflict
  matrix (T0.5-09) runs on the server side; its device half (rewriting ids, rolling back refused changes, convergence
  through PowerSync within 10 s) runs once the phones sync.
- `item_field_locks`, the intents of rule 12 and `actions.undo` come with their features.

## Try it

`pnpm dev` starts Postgres and PowerSync and fills the sample tenant; PowerSync answers on
`http://localhost:8180/probes/liveness`. Tests that need Docker:

| Test                                                     | Shows                                                                                                                                                                                    |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/sync/src/server/apply.integration.test.ts`     | The executor: savepoints, replay, remap, cascade                                                                                                                                         |
| `apps/api/src/sync/conflict-matrix.integration.test.ts`  | Rules 1–14 with two devices and a pipeline writer through `POST /v1/sync/upload`: server rows, outcomes, and what the streams of the registry send each device                           |
| `apps/api/src/security/command-fuzz.integration.test.ts` | Every `clientCallable` command attacked by another tenant; commands that are not `clientCallable` refused                                                                                |
| `packages/db/src/database.integration.test.ts`           | The publication: `powersync_repl` reads every tenant in the tables for devices, and no other table                                                                                       |
| `tools/scripts/powersync.integration.test.ts`            | The service of `infra/compose`: a stream per tenant through the JWKS, `aud=api` refused, `compact`                                                                                       |
| `apps/api/src/sync/powersync.integration.test.ts`        | Devices on PowerSync's SQLite against the real API and PowerSync: first sync, offline writes, two devices, kept refusals, a too-old build. `SPIKE_ROWS=50000` sizes the large first sync |
| `apps/mobile/e2e/sync.spec.ts` (`pnpm e2e`)              | The web app in a browser: the account's theme and language arrive, also after PowerSync was gone                                                                                         |

Without Docker, `packages/sync/src/client/*.test.ts` run the client on PowerSync's SQLite in Node: the `Repo` contract,
writes, uploads, remaps, kept refusals and the view rules of §3.4.2.
