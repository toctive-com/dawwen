# SPIKE-01: PowerSync on every platform

**Question.** Does PowerSync carry the write path of 02-architecture §3.4 on every platform of Dawwen: a command run
offline, queued in `client_commands`, run again by the server, and the device's rows replaced by the server's at the
covering checkpoint? Do the conflict cases hold, how long does a first sync of 50 000 rows take, and do the client
tables behave as §3.4.2 assumes? The web and desktop legs decide between PowerSync and the fallback client of §3.3
(`T0.5-23`/`T0.5-24`).

**Result so far: go for the web; the desktop app on Linux needs a change in its shell first.** PowerSync's SQLite in
Node (the same core as every platform) passed every case that a Linux computer with Docker can run, and the web app in
Chromium and Firefox passed the stream and the first sync; its writes have no browser test yet. In the desktop app on Linux, WebKit refuses PowerSync's worker because the app's pages come from
`tauri://localhost` ([Desktop on Linux](#desktop-on-linux)); the fallback client of §3.3 would meet the same wall, so
it is not a reason to leave PowerSync. iOS, Android, macOS and Windows need a person with those devices:
[the checklist](#checklist-for-the-owner). T0.5-01 stays open until both are done.

1. **The write path works as planned.** A command runs in one local transaction, its row in `client_commands` is the
   only thing uploaded, and PowerSync replaces the optimistic rows with the server's once nothing waits for upload.
   A refused command's local change disappears at that checkpoint by itself: the device only drops its undo rows.
2. **Uploads go per transaction.** `getCrudTransactions()` never splits a command from its local effects; batches of
   at most 50 commands never cut a transaction in two. 100 commands written offline uploaded as 50 + 50.
3. **The client tables are views**, as §3.4.2 says: no upsert, no unique index, no AFTER trigger. Validation and
   natural keys live in `DEVICE_ROWS` of `@dawwen/core` and the device `Repo`, which selects before it writes.
4. **FTS5 works next to the views** in a real table of our own (Node), and all four SQLite builds of the web SDK
   contain FTS5. The index itself comes with offline search (T3.5-20).
5. **A first sync of 50 000 rows takes 37–40 s in a browser**, against 2 s in Node. The browser writes through
   IndexedDB; 06-quality asks for < 60 s on a 4G profile, which this does on a local network. OPFS (T0.5-13) should be
   faster; measure again there and with a 4G profile before M0 ends.
6. **The web build needs PowerSync's own worker file.** Metro cannot bundle it, so `powersync-web copy-assets` puts it
   into `public/@powersync/` before every build, and the app names it (`apps/mobile/src/sync/database.ts`). One file
   runs both SQLite and the stream.
7. **A change of the API's signing key stops the streams for a while.** PowerSync keeps the keys it fetched and asks
   for an unknown one only now and then: after an API restart with new keys (development makes them at each start) it
   answered 401 `PSYNC_S2101`. Production keys are stable; a rotation must publish the new key in `JWT_PUBLIC_KEYS`
   well before the API signs with it.
8. **Workers need an ordinary origin.** See [Desktop on Linux](#desktop-on-linux).
9. **Tests cannot take a browser offline with its emulation:** the stream in the shared worker stays open. The browser
   test stops PowerSync instead.

## Measurements

One Linux computer, Postgres 17 and PowerSync 1.31.1 in Docker, the API from this checkout. Node: `@powersync/node`
1.4.1 with Node's own SQLite. Web: the production build of the web app with `@powersync/web` 2.7.2 (IndexedDB), behind
the HTTPS proxy of the browser tests. No network throttling.

| What | Node | Chromium | Firefox |
| --- | --- | --- | --- |
| First sync, 2 000 rows | 0.1 s | | |
| First sync, 50 000 rows (until the settings of the same checkpoint show) | 2.0 s | 37 s | 40 s |
| Storage after 50 000 rows | | 43 MB | 112 MB |
| Opening again with 50 000 rows (reload until the home screen) | | 0.2 s | 0.6 s |
| One command written offline (local transaction) | 3.1–3.7 ms | | |
| 100 offline commands: upload and settle | 0.6–0.7 s | | |

The numbers come from `apps/api/src/sync/powersync.integration.test.ts` (`SPIKE_ROWS=50000` for the large one) and a
one-off browser run of the same 50 000 workspaces against the E2E stack.

## What was tested

| Case | Where | Result |
| --- | --- | --- |
| Offline command → `client_commands` → `POST /v1/sync/upload` → server runs it again → checkpoint replaces the row | `powersync.integration.test.ts` | Pass |
| Per-transaction upload, batches of ≤ 50 | `packages/sync/src/client/client.test.ts`, integration | Pass |
| Two devices change different fields of one row: both survive | integration (F0.5-AC1) | Pass, converged < 10 s |
| Refused command: kept for a newer build, local change rolled back by the checkpoint | integration (F0.5-AC12) | Pass |
| Build below `MIN_CLIENT_BUILD_*`: no token, queue kept, "update required" | integration (F0.5-AC12) | Pass |
| `id_remap`: the device moves its row to the server's id and rewrites its local tables | `client.test.ts` | Pass |
| Rejection cascade (`E_DEPENDENCY_REJECTED`) | server: `apply.integration.test.ts` | Pass (device side keeps the same rule) |
| Each device gets only its tenant; `aud=api` and tokens of other keys refused | integration (F0.5-AC5, F0.4-AC10) | Pass |
| `@dawwen/core` Repo and command contract on PowerSync's schema | `packages/sync/src/client/contract.test.ts` | Pass |
| Client-table checklist of §3.4.2 (views, no upsert/unique/AFTER trigger, raw table + FTS5, local-only tables) | `packages/sync/src/client/views.test.ts` | Pass |
| The web app: token, worker, SQLite, stream; a change of the account arrives, also after PowerSync was gone | `apps/mobile/e2e/sync.spec.ts`, Chromium, Firefox and WebKit | Pass, over a WebSocket (below) |

**WebKit and the HTTP stream.** Over HTTP (PowerSync's default), WebKit never reported to the page that the HTTP/2
stream was reset when PowerSync stopped: the page stayed on the dead stream, asked for no new token and never connected
again, until a reload. Chromium and Firefox reconnected within seconds. Over a WebSocket, PowerSync's other transport,
all three reconnect and catch up, so the web app streams over a WebSocket (`transport: 'web-socket'` of `SyncClient`).
Safari and the desktop app on macOS are the same WebKit; check them on the owner's run.
| SQLCipher on native | — | Not run: needs the phones |

## Desktop on Linux

The desktop app is the web build in WebKitGTK 2.52 (Tauri 2.13, the `app:build:e2e` build driven over WebDriver), with
the API and PowerSync of `pnpm dev`.

- Sign-in works, and the session is kept in the system keyring.
- **Sync does not start.** WebKit answers the start of PowerSync's worker with "Cross-origin script load denied by
  Cross-Origin Resource Sharing policy": the page's origin is `tauri://localhost`, a module worker is always loaded
  with CORS, and Tauri's protocol sends no `Access-Control-Allow-Origin` (its `security.headers` cannot set one).
- The webview has `SharedWorker`, IndexedDB and WebAssembly, but no OPFS (`navigator.storage.getDirectory`).
- macOS serves the app from `tauri://localhost` too, so it most likely fails the same way. Windows serves it from
  `http://tauri.localhost`, an ordinary origin, so it should work: the owner's checklist tests it.

**What it needs:** the desktop shell must serve the pages from an origin that may start module workers: a custom
protocol handler of ours that adds the CORS header for the app's own files, or a local HTTP origin, each checked against
the rules of 02 §9.7 (T0.5-13, which decides the desktop's database location, is the natural place). Until then the app
opens no database on `tauri:` (`apps/mobile/src/sync/database.ts`) and keeps its own theme and language there.

## Checklist for the owner

These legs need devices that this computer does not have. Each one is a go when every line passes.

**iOS and Android** (needs `@powersync/react-native` with `@op-engineering/op-sqlite` and an async-iterator polyfill
in `apps/mobile`, which this change does not add yet; T0.5-07 stays open for it):

- [ ] Sign in on a development build (docs/dev-setup.md) against `pnpm dev`; the theme set on the web arrives.
- [ ] Airplane mode: change the theme and the language, quit and reopen the app: both stay.
- [ ] Back online: the web app shows the same theme within seconds; `sync_commands` has the commands as `applied`.
- [ ] 50 000 workspaces in the tenant (the SQL of the integration test): time the first sync after sign-in, on Wi-Fi
      and on a 4G profile (< 60 s, 06-quality).
- [ ] SQLCipher: the database file is not readable with `sqlite3` without the key; the key is in the Keychain or the
      Keystore only (T0.5-12).

**Windows desktop** (WebView2, `http://tauri.localhost`):

- [ ] `pnpm --filter @dawwen/desktop app:dev` against `pnpm dev`: sign in, the theme set on the web arrives.
- [ ] Quit, go offline, start again: the app opens with the stored rows; back online it catches up.
- [ ] 50 000 workspaces: time the first sync.
- [ ] Note the folder of the database (T0.5-13 decides it).

**macOS desktop** (WKWebView, `tauri://localhost`): after the shell change above, the same four lines. Before it,
confirm that the console shows the same CORS refusal, so the fix is known to cover macOS.

## Go or no-go for the web

**Go for the web.** In Chromium and Firefox, PowerSync's web SDK opens its SQLite in the worker, takes the token, follows
the stream across a loss of PowerSync, and syncs 50 000 rows within the budget on a local network. The write path of §3.4
(the same `Repo`, outbox and contract as the other platforms: offline writes, upload, rollback, id remap, kept commands)
ran on PowerSync's SQLite in Node, not yet in a browser: a browser test that writes offline and uploads is still to
come (T0.5-07). The fallback client (`T0.5-23`, `T0.5-24`) does not start. Watch the first-sync time with OPFS and a 4G
profile (T0.5-13).

**Desktop: not yet decided.** The Linux failure is the origin of the shell's pages, which a wa-sqlite client would need
to fix as well, so it does not trigger the fallback. Decide after the shell serves the pages from a worker-capable
origin and the Linux run above passes.
