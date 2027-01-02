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
   and says which in `id_remap`, or the command adapted itself to the server's state and called
   `CommandContext.reconcile()`, as `timer.start` does when it ends another device's session) or `rejected` with an
   error code. A repeated upload gets the stored outcome.
5. **PowerSync** reads the changes of the published tables from Postgres and sends them to the devices of the user or
   the tenant (`infra/powersync/sync.yaml`). They replace the local values once the device has nothing left to upload.

Nothing on a device writes the history (`action_groups`, `action_log`) or a column that the server owns: devices
receive those.

## The rules

The 14 rules of 02-architecture §3.4, and rule 15 on old apps. "Waits" names the task that brings what is missing.

| # | Rule | In the code | State |
| --- | --- | --- | --- |
| 1 | **Ids come from the device.** A command carries the UUIDv7 of every row it creates, so later commands can name it offline. A command is known by its own id. | `args` of `defineCommand`; `createIdGenerator()` of `core/ids.ts` | Done |
| 2 | **Last writer wins per field, in the order the server receives them.** An update carries only the fields that changed. The server stamps `updated_at`. | `update()` of the `Repo` writes only changed values | Done |
| 3 | **The registry is the allow-list.** Only `clientCallable` commands of `offline-inventory.ts`, with valid arguments, and never a server-owned column. | `resolveUpload()`, `serverOwnedColumns()`, `pnpm check:commands` | Done |
| 4 | **Invariants on the current state of the server**, inside the transaction. Outcome `applied`, `reconciled` or `rejected`. | `run` of each command, `lock()`; `applyUpload()` | Done. The `sync_rejected` notification waits for notifications (T3.7-14) |
| 5 | **Deletes are soft** (`deleted_at`). Delete wins over a concurrent edit; the edit stays in `action_log`. | `deleted_at` columns, retention `tombstone` in `registry.ts` | Done for `workspaces`; each table with its migration |
| 6 | **A person beats a machine.** A user's edit locks its fields (`item_field_locks`); the pipeline and the agent then only suggest. | — | The table is in (T4.2-01); waits for its writers (M1, T4.2-17, T2.3-06) |
| 7 | **Append-only where history matters.** Only set-once columns (`deleted_at`, `confirmed_at`) change. | The rights of `access.ts` (no `UPDATE` or `DELETE` for `dawwen_app`) | Done for the history tables; each new table with its migration |
| 8 | **Order by fractional `sort_key`**, so two reorders meet without renumbering. | `sortKey()` column; `moveSortKeys()`/`appendSortKey()` of core | Done for `workspaces` |
| 9 | **Long text is last writer wins** in v1; old versions stay in `action_log.before` for 90 days. | `action_log`, retention | Done; items arrive in M1 |
| 10 | **Uploads are idempotent.** The stored outcome answers a repeated command, so a crash between commit and answer is harmless. | `sync_commands`, `applyUpload()` | Done |
| 11 | **Natural keys have a merge policy:** `deterministic_id` (the key gives the id), `upsert_remap` (the server keeps its row and answers `id_remap`), or `reject`. | `merge` in `registry.ts`, `NATURAL_KEYS` of `@dawwen/db`, `remapIds()`; `applyRemap()` of `@dawwen/sync/client` | Done. The server rewrites the later commands of the device; the device moves its row to the server's id and rewrites its local tables |
| 12 | **Intents, not state.** A device asks (`review.decide`, `capture.reprocess`, …) and the server changes the state it owns. | The effects of `runCommand()` (`packages/db/src/commands/effects.ts`): server-owned state, jobs and notifications in the command's transaction | `capture.create` (a typed capture is stored and sent to `capture.process`) and `capture.reportAudioMissing` (T1.2-07); the others with their features (M1 and later) |
| 13 | **Only the server writes the history.** `source` and the actor come from the session, never from the request. Undo is a command whose inverse the server computes. | `runCommand()`; `local_action_log` on the device | Done; `actions.undo` waits for T3.4-01 |
| 14 | **A refusal undoes only its command** (savepoint). A command that needs a row of a refused command is refused with `E_DEPENDENCY_REJECTED` and the root's id and code. | `applyUpload()` | Done |
| 15 | **Old apps keep working.** Arguments only grow; anything else needs a new `v` and an `upcast`. An app below `MIN_CLIENT_BUILD_*` gets `426`. A command refused because app and server do not fit is kept on the device and sent again after an update. | `upcast` in the registry, `client-commands.json` and its CI check, `ClientBuildGuard`, `keepRejected()`, `replayRejected()` | Server done, on the upload and on `GET /v1/sync/token`. Done on the device too: `settleOutcomes()` keeps such a command in `local_rejected_commands`, a `426` on the upload moves its whole batch there and holds every later command behind it (never expired before it is sent, replayed under its own id for rule 10), and `SyncClient.replayRejected()` (or the uploader, when the queue was not empty at the start) queues them again after an update. The banner and the "N تعديلات مستنية تحديث" row: `src/sync/status.tsx` of the app (T0.5-10) |

The conflict matrix (T0.5-09) runs every rule with two devices of one user and a pipeline writer: see
[Try it](#try-it). A rule that needs a table of a later milestone is a `todo` there that names the task bringing it.

## What reaches a device

`packages/db/src/registry.ts` decides, table by table. Only a table with `sync` leaves the server:

- `bucket`: `user` sends the rows of the user (`user_id` = the token's `sub`), `tenant` the rows of the tenant. Both
  filter on the `tenant_id` of the token too, so another tenant's rows never reach a device.
- Reference data (`rls: 'system_readable'`, 02 §2.1) also sends the rows of the system tenant, in a stream
  `reference` without parameters that every device shares: the curated national holidays of `calendar_overrides`
  (D-041). Devices read them and never write them; the policy `system_write` refuses them to the API in any scope.
- `direction`: `both` when devices change it through commands, `down` when they only read it.
- `serverOwned`: columns that no command from a device may set; `'all'` for tables that only the server writes.
- `window`: only rows with `in_window` are on devices. The writing command sets it with `core/sync/window.ts`, and the
  nightly job `sync.window_sweep` (03:30 Africa/Cairo) moves it when a row ages out or comes in. A row whose moment is
  NULL stays, so a rule with a condition takes a generated column that is NULL while the row must stay:
  `reminders.finished_at` is `updated_at` once a reminder fired or was cancelled, so waiting reminders stay and finished
  ones leave after 30 days. Such a table's `updated_at` trigger (`set_updated_at_unless_swept`) ignores a change of
  `in_window` alone, so the sweep does not restart the window.
- `onlyOnServer`: columns that never leave the server. `rows`: only rows with these values. `atLeast`: only rows whose
  number is at least this. `live`: only rows without `deleted_at`, for a projection that a removal takes off devices
  (`memory_facts`: a forgotten fact leaves at once; its row stays on the server until its purge).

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
  sets `updateRequired`. `status$` has `connected`, `hasSynced`, `lastSyncedAt`, `pending`
  (commands in the queue), `kept` (refused for this build), `updateRequired`, and `uploadFailed`/`downloadFailed` (the
  last attempt failed; PowerSync tries again). `syncNow()` opens the stream again at once, which also uploads the queue.
- **`@dawwen/sync/status`** reads a `SyncState` without PowerSync, so the app's tests use it as it is:
  `syncIndicator()` (below), `waitingForUpdate()` (`kept`) and `isRejectedNoticeDue()`.
- **`@dawwen/sync/tables`** is the columns of the synced tables (`SYNCED_TABLES`) without PowerSync, so the app's
  tests build them on Node's SQLite to run the SQL of its screens.
- **`@dawwen/sync/react`** is what screens use (`SyncProvider`, `useQuery`, `useSyncStatus`, `useSyncClient`,
  `useActiveScope`) without `SyncClient` and the commands behind it, so the web app's sign-in page does not load
  them. The app's sync provider takes it, and loads `src/sync/start.ts`, with `SyncClient`, by `import()` at the
  first start.
- **After an upload** `settleOutcomes()` handles each answer: a `reconciled` one with `id_remap` moves the local row to
  the server's id (`applyRemap()`); a `rejected` one drops its `local_action_log` rows, and PowerSync puts the server's
  row back at the next checkpoint, so the local effect is undone without code of ours. Refusals that only a newer app
  can fix are kept (rule 15). A kept command names the server's id: remaps run after the refusals of their batch, and a command kept later is
  rewritten through `local_id_remap`.
- **A refused build** (`426 E_CLIENT_TOO_OLD` on the upload, F0.5 AC 12). The server ran none of the batch, so the
  uploader moves every command of it to `local_rejected_commands` (`E_CLIENT_TOO_OLD`, the build that sent it) and
  deletes it from `ps_crud` in the same local transaction: no command is ever both queued and kept, and none is in
  neither. While such a row exists, every later command follows it there without being sent, under the same code and
  for the same refused build: the server knows nothing of the kept ones, so it could not cascade a dependent command
  (rule 14), which would otherwise run first and fail for good. After an update (another `build_id`), `replayRejected()`
  queues them all again in `client_seq` order with their `v`, so the server upcasts them, and **with their own ids**: a
  command that ran but whose answer was lost before the refusal then gets its stored outcome instead of running twice
  (rule 10). Commands the server refused itself (`E_UNKNOWN_COMMAND`, `E_INVALID_ARGS` and their cascade) go with new
  ids, since the server keeps their refusal. When the new build starts with commands still in the queue, the uploader
  holds those too and queues everything once the queue is empty. A server that lowers `MIN_CLIENT_BUILD_*` without an
  update does not release them: only a new build does.
- **Kept for how long.** A command the server refused itself is removed after 30 days, the time the server keeps the
  outcomes that its dependents are checked against. A command kept for a `426` is never removed before it is sent:
  the server has never seen it, and AC 12's "nothing is dropped" wins over its "kept 30 days". Only an update releases
  it. Its protection against running twice is the server's row of it in `sync_commands`, so that row must outlive
  it: a retention rule for `sync_commands` has to keep the rows of commands that may still be replayed.
- **Screens** read with `useQuery` and write with `useSyncClient().write()`, below `SyncProvider`. A command that creates
  a row takes its id from `client.newId()` (UUIDv7). A row that has a place in a list takes its key from core:
  `appendSortKey(rows)` at the end, `moveSortKeys(rows, from, to)` for a move. Each key ends in random digits, so two
  devices that fill one gap offline make different keys. Two rows can still arrive with one key (rows written before,
  or by another writer): ties sort by id, and a move that finds no gap, or a key past 24 characters, gives the whole
  list new evenly spread keys, one `reorder` command per row. The workspace screen (`apps/mobile/src/workspaces/`)
  does all of this. Local-only tables:
  `local_action_log`, `local_rejected_commands`, `local_id_remap`, `local_counters` (the next `client_seq`) and
  `local_kv`, settings of this device alone as JSON by key (`DEVICE_VALUES`), written with
  `client.setDeviceValue(key, value)`: no command, nothing uploaded. Keys: `active_scope` (below) and `seen_zone`,
  the time zone this device last settled in (F0.9 Language & region, docs/navigation.md).
- **The active scope** (F4.1): `useActiveScope()` gives `{ scope, setScope }`. The scope is one workspace or the
  portfolio (the default), stored in `local_kv`, so each device has its own. A workspace that is archived, deleted or
  not on the device reads as the portfolio, and one the server merged into another row is followed through
  `local_id_remap`. Views that show one workspace add `scopeFilter(scope, 'items.workspace_id')` to their `WHERE`;
  nudges, reminders and the daily plan stay portfolio-wide.
- **Item views** (F4.5, T4.5-01) are a `ViewQuery` of `core/views` (scope, filters, sort, group, limit), compiled by one
  compiler for both databases: `deviceViewSql(query, context)` gives the SQL for `useQuery` and `readView(tx, query,
  context)` the rows on a device, `readView(tx, query, context)` of `@dawwen/db` the same ids in the same order on the
  server, inside `withTenant`. `viewContextOf(tenantId, resolveContext)` gives the user-day, its start (Fajr under
  `day_rollover='fajr'`, where due times are cut) and the week start. The compiler
  writes every value as a parameter, reads only the columns of `VIEW_COLUMNS`, always adds the tenant and
  `deleted_at IS NULL` (also to the tags, people, projects and sub-items it reads), and bounds ids, text and rows. A
  postponed count counts the `item_postponements` rows in the sync window, the ones a device has. The text filter `q`
  is a plain substring of the title or body until the device search index (T3.5-20) lands.
- **The app** (`apps/mobile/src/sync/`) starts one client per signed-in user and closes it at sign-out; the rows stay on
  the device. The web app and the desktop app use `@powersync/web` with one database per user (`dawwen-<user id>.db`)
  and the worker that `powersync-web copy-assets` puts into `public/@powersync/` before every build. They stream over a
  WebSocket: over HTTP, WebKit never notices that PowerSync reset the stream, and would not connect again after a
  restart of PowerSync ([SPIKE-01](spikes/SPIKE-01.md#what-was-tested)); the proxy in front of PowerSync must pass
  WebSocket upgrades, which Coolify's Traefik and Caddy do by default, and the security policy names PowerSync's server as
  `https://` (write checkpoints) and `wss://` (the stream), because WebKit does not let an `https:` source cover a
  WebSocket (`infra/web/csp.ts`, for the web and the desktop alike). Phones stream over a WebSocket too, so one path
  through the proxy serves every device.
- **Phone storage** (`src/sync/database.native.ts`, T0.5-07): `@powersync/react-native` on op-sqlite, the adapter
  PowerSync recommends, with the same `@dawwen/sync/client`, schema and `fileOf()` name as the web.
  - **One file per user**, `dawwen-<user id>.db` in the app's documents directory (`Paths.document` of
    expo-file-system: the app's own Documents folder on iOS, its files directory on Android, which has no backup since
    `allowBackup` is off).
  - **Encrypted with SQLCipher** (F0.5 "On-device protection"). op-sqlite is built with it by `"op-sqlite":
    { "sqlcipher": true }`, which Gradle reads from `apps/mobile/package.json` and CocoaPods from the root
    `package.json` (the first one above pnpm's store); a test keeps the two equal. Each user's database has its own
    random 256-bit key, given to SQLCipher as a raw key (`x'…'`, so no PBKDF2 at each of PowerSync's six
    connections) and kept in the Keychain or the Keystore through expo-secure-store as
    `dawwen.database-key.<user id>`, readable after the first unlock and never copied to another device
    (`AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`). Signing out keeps the file and its key (F0.4).
  - **A file without its key goes into quarantine** before a new key and a new file are made: nobody can read it, and
    that happens when an iPhone backup is restored to another device (the Documents folder comes back, the Keychain item
    does not) or when Android's Keystore loses its entry. The file, its `-wal` and its `-shm` are renamed
    `dawwen-<user id>.db.orphaned-<ms since 1970>[-wal|-shm]`, and every start deletes those older than 30 days
    (`QUARANTINE_DAYS`; by age rather than by count, so a device never keeps them longer). Its rows come again from the
    server; commands it had not uploaded cannot be read without the key, so the loss is never silent: a note
    (`dawwen-<user id>.lost-edits`, `src/sync/lost-edits.native.ts`) makes the sync status say once, in a toast and then
    in its details while the app runs, that edits made on this device before that date and not yet synced could not be
    recovered (`sync.lost_edits`).
  - **A start that fails** (the Keychain or the Keystore did not answer) never opens a database without a key. The
    indicator shows its error state, and `SyncSlot` (`src/sync/provider.tsx`) tries again after 1, 2, 4 … seconds, at
    most a minute apart, at once when the app returns to the foreground (`AppState`), and when the indicator is pressed.
  - Hermes has no Web Crypto: `src/web-crypto.native.ts` gives `crypto.getRandomValues` from expo-crypto to the ids of
    commands and to the keys. The language not yet sent to the server (below) waits in a small file of the documents
    directory, since phones have no `localStorage`.
  - **`/dev/database`** in development and preview builds checks all of it without an account: PowerSync's extension
    and `APP_SCHEMA` open on an encrypted file, `PRAGMA cipher_version` answers, and the file does not open without the
    key (`src/sync/check.native.ts`). The mobile build opens it on an Android emulator; on the iOS simulator, which asks
    before it opens a link, the same check runs at the start when it finds a `dawwen-check-request` file, and writes its
    result to `dawwen-check.done` last, which the script waits for.
- **Web and desktop storage** (`src/sync/database.ts`, T0.5-13):
  - **OPFS** where the browser has it (PowerSync's `SimpleOpfsVFS`: the database and its journal as two files,
    `powersync/dawwen-<user id>.db/database` and `…/journal` in the origin private file system, held by a dedicated
    worker). It needs no cross-origin isolation, so no
    `Cross-Origin-Opener-Policy` or `-Embedder-Policy` header and no change of the CSP beyond `worker-src 'self'`.
  - **IndexedDB** (`IDBBatchAtomicVFS`) where OPFS is missing or refused: private windows of Firefox and Safari, and the
    desktop app on Linux. A database never moves, because a new one would start empty and lose the commands that wait
    for upload: at each start the app looks for the file in OPFS first (where an empty one in IndexedDB may sit beside
    it, after a start on which OPFS failed), then in IndexedDB (opening the name without creating it where
    `indexedDB.databases()` is missing, Firefox before 126). Neither store is encrypted (F0.5). This store needs
    wa-sqlite's asyncify build (2.2 MB, twice the synchronous one of OPFS); in WebKit its optimizing compilation keeps
    two cores busy for about 15 s after each page load, which the browser tests switch off
    ([dev-setup.md](dev-setup.md#end-to-end-tests)). The desktop app on Linux pays it once per start.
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
- **What the user sees** (`src/sync/status.tsx`, T0.5-10), above every screen of a signed-in user. Nothing of it
  blocks the screen below.
  - An indicator at the top end: `synced` (✓), `syncing` (connecting, transferring, or commands in the queue),
    `offline` with the number of waiting changes (no stream to PowerSync, whatever the reason), or `error` (the server
    refuses this build, commands wait for an update, or the stream works but uploads fail).
  - Tapping it opens a sheet: the state, the last complete sync in Cairo time, the commands waiting for their upload,
    the row "N تعديلات مستنية تحديث" / "N changes waiting for an update" when `waitingForUpdate()` is above 0, and
    "Sync now". Pending recordings join the sheet with F1.2 (`local_uploads`); until then the row is not shown.
  - The "update required" banner while the API answers `426 E_CLIENT_TOO_OLD`. It is not modal and has no button that
    leaves the page, so a recording or an edit is never interrupted (capture-safe); the changes wait on the device.
  - `sync_rejected` on the device is a toast with "Details": when commands begin to wait for an update, one by one
    (rule 15) or as the batch of a refused build; once while the build is refused or its changes are held for an update
    (`heldForUpdate`, known from the device's own rows, also offline), since every further change waits for the same
    update. Not at start for what was kept before, and not for ordinary refusals (rule 4).
    A push to the device's OS comes with notifications (T3.7-14), raised by the server.
- **Theme and language** are `user_settings.theme` and `user_settings.locale`: a change on one device reaches the others,
  phones included. The device keeps the last value only for the first paint (`device-theme.ts`, `device-locale.ts`).
  A new language also sets `devices.locale` through `PATCH /v1/devices/current` ([API](api.md#device-language)), and so
  does taking the account's language. A refused send is tried again with a growing pause, at once when the stream is
  back, and after a reload or a restart of the app (`src/sync/device-language.ts`, `unsent-locale.ts`).

## Capture audio on the device

Audio never goes through sync (02-architecture §3.5). The app saves each recording, with its sidecar manifest, in a
capture directory **before any network call**, and the uploader (F1.2) sends it to the object store from there.
`captureFiles()` (`apps/mobile/src/capture/files.ts`) is the one `CaptureFileStore` of the app (`store.ts`), on a
`FileBackend` per platform:

| Platform | Where | Backend |
|---|---|---|
| iOS, Android | `documentDirectory/captures/` (not the cache) | `backend.native.ts` (expo-file-system) |
| Browser, desktop app | the folder `captures` of the origin private file system | `opfs.ts` |
| Browser or web view without a page-writable OPFS (Safari before 26, WebKitGTK, private windows) | the IndexedDB database `dawwen-captures` | `indexeddb.ts` |

A browser keeps the store that already holds files (`chooseCaptureStorage()` in `backend.ts`), like the database.

Files of one capture, named by its id (only a UUID can name a file):

- `<id>.<ext>` the finished audio (`.m4a`, `.webm`, `.ogg`, `.mp3`, `.wav`). It appears by a rename, so a file with
  this name is always complete; the store never overwrites the audio of a capture.
- `<id>.<ext>.part` a recording in progress. `startAudio()` returns a writer: each chunk is appended as it arrives and
  hashed (streaming SHA-256, `sha256.ts`), so a crash loses at most the last chunk; `finish()` renames it and returns
  `bytes` and `sha256` for `capture.create` and `/uploaded`. `recoverPartial()` finishes what a crash left behind.
- `<id>.json` the sidecar manifest (`sidecar.ts`: `{id, source, kind, workspace_hint_id, recorded_at, duration_ms,
  audio_mime, has_external, part_roles}`), written at record start and again at stop through `<id>.json.tmp` and a
  rename. A capture made on a locked phone writes only these two files and never opens the database.

`list()` gives, per capture, its finished audio, its unfinished recording and whether it has a sidecar: the startup
reconciler (T1.2-05) works from it. `readAudio()` reads a range for an upload part, `hashAudio()` hashes a file again.

**On iOS** the app's module `apps/mobile/modules/capture-storage` (Swift, autolinked from `modules/`) excludes the
directory from iCloud and device backups and gives it the protection class `completeUntilFirstUserAuthentication`, so a
lock-screen capture can be written and the background uploader can read while the phone is locked (02 §9.1). It runs
at every start and sets files that are already there too; when it fails, captures are still saved. Android keeps the
directory in app-private storage, and `allowBackup: false` keeps it out of Google backups.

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
  and `apply.integration.test.ts` shows how an upload is tested. Its runs in `COMMAND_RUNS` start from what earlier runs
  left. When no offline command makes a row that it needs (an alias, which only the server writes), a `given` run writes the
  row through the `Repo`, as if the server had synced it down; the recorded set of a release writes these rows first,
  so they may only name each other. A row of a user (`notifications.user_id`) names them with `SESSION_USER`, which
  the contract and the replay put in place of the session's user (`givenRow`).
- Give it an entry in `apps/api/src/security/testing/commands.ts`: arguments that the server applies, and either an
  attack that names another tenant's rows wherever it takes an id, or `noIds` saying why it takes none. A create whose
  id names the new row also needs `oracle`, saying why a foreign id may be refused where a random one is applied
  ([auth](auth.md)). The command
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

- **Phones on real devices.** An Android emulator signed in against `pnpm dev`, synced both ways and wrote offline
  ([SPIKE-01](spikes/SPIKE-01.md#phones)); the iOS simulator of the mobile build only opens the encrypted database. An
  iPhone or iPad against a server, a real Android phone and the first-sync time on 4G are on the owner's checklist of
  [SPIKE-01](spikes/SPIKE-01.md#checklist-for-the-owner).
- **The desktop app on macOS and Windows** has not run sync yet: the owner's checklist of
  [SPIKE-01](spikes/SPIKE-01.md#checklist-for-the-owner).
- The sync counters (T0.5-14), and the `sync_rejected` push of the server (T3.7-14). The conflict matrix (T0.5-09)
  runs on the server and on devices in Node; it has not run on a phone yet.
- `item_field_locks`, the intents of rule 12 and `actions.undo` come with their features.

## Try it

`pnpm dev` starts Postgres and PowerSync and fills the sample tenant; PowerSync answers on
`http://localhost:8180/probes/liveness`. Tests that need Docker:

| Test | Shows |
| --- | --- |
| `packages/sync/src/server/apply.integration.test.ts` | The executor: savepoints, replay, remap, cascade |
| `apps/api/src/sync/conflict-matrix.integration.test.ts` | Rules 1–14 with two devices and a pipeline writer through `POST /v1/sync/upload`: server rows, outcomes, and what the streams of the registry send each device |
| `apps/api/src/security/command-fuzz.integration.test.ts` | Every `clientCallable` command attacked by another tenant; commands that are not `clientCallable` refused |
| `packages/db/src/database.integration.test.ts` | The publication: `powersync_repl` reads every tenant in the tables for devices, and no other table |
| `tools/scripts/powersync.integration.test.ts` | The service of `infra/compose`: a stream per tenant through the JWKS, `aud=api` refused, `compact` |
| `apps/api/src/sync/conflict-devices.integration.test.ts` | The device half of the matrix with real clients through PowerSync: convergence within 10 s (AC 1), rollback of a refusal, delete against edit, replay after a crash (AC 4), `id_remap` rewriting local rows, undo log and kept commands (AC 8), the cascade under its root (AC 3, AC 12), the tenant and user of the stream (AC 5) |
| `apps/api/src/sync/powersync.integration.test.ts` | Devices on PowerSync's SQLite against the real API and PowerSync: first sync, offline writes, two devices, kept refusals, a too-old build whose kept command the next build sends. `SPIKE_ROWS=50000` sizes the large first sync |
| `apps/mobile/e2e/sync.spec.ts` (`pnpm e2e`) | The web app in a browser: the account's theme and language arrive, also after PowerSync was gone; two tabs share one database, and where it lies (OPFS or IndexedDB) |
| `apps/mobile/e2e/sync-status.spec.ts` (`pnpm e2e`) | The indicator offline and back, "Sync now", the "update required" banner for a `426` on the token, and AC 12: a change uploaded with a `426` waits in the row and the toast, and the next build (the same bundle with another build number) sends it |

Without Docker, `packages/sync/src/client/*.test.ts` run the client on PowerSync's SQLite in Node: the `Repo` contract,
writes, uploads, remaps, kept refusals, the view rules of §3.4.2, and that no device code writes the history (AC 9).
`apps/mobile/test/database.native.test.ts` and `database-check.native.test.ts` pin the phone's file, key and check with
the native layer replaced; the mobile build (`.github/workflows/mobile-build.yml`) runs the check on an emulator and a
simulator.
