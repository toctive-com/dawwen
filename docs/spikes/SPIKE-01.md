# SPIKE-01: PowerSync on every platform

**Question.** Does PowerSync carry the write path of 02-architecture §3.4 on every platform of Dawwen: a command run
offline, queued in `client_commands`, run again by the server, and the device's rows replaced by the server's at the
covering checkpoint? Do the conflict cases hold, how long does a first sync of 50 000 rows take, and do the client
tables behave as §3.4.2 assumes? The web and desktop legs decide between PowerSync and the fallback client of §3.3
(`T0.5-23`/`T0.5-24`).

**Result so far: go for the web and for the desktop app on Linux.** PowerSync's SQLite in Node (the same core as every
platform) passed every case that a Linux computer with Docker can run, and the web app in Chromium and Firefox passed
the stream and the first sync; a write in one tab shows in another with PowerSync stopped (T0.5-13). The desktop app on
Linux syncs since T0.5-13, without a shell change: it opens the database without a shared worker and lets the CSP name
the WebSocket ([Desktop on Linux](#desktop-on-linux)). The phone app has the client since T0.5-07
(`@powersync/react-native` on op-sqlite with SQLCipher): an Android emulator signed in against `pnpm dev`, synced both
ways, opened offline after a restart, wrote offline and uploaded once back, and kept the database encrypted ([Phones](#phones)). No real phone and
no iPhone has synced yet. iOS, Android, macOS and
Windows need a person with those devices: [the checklist](#checklist-for-the-owner). T0.5-01 stays open until they are
done.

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
8. **On `tauri://localhost` a shared worker cannot load PowerSync's parts; a dedicated worker can.** See
   [Desktop on Linux](#desktop-on-linux).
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

## Phones

`apps/mobile/src/sync/database.native.ts` opens PowerSync with `@powersync/react-native` 2.4.4 and
`@op-engineering/op-sqlite` 18.2.5 built with SQLCipher, the adapter that PowerSync recommends, on Expo SDK 58 and
React Native 0.88. No Expo config plugin is needed: both are autolinked, and op-sqlite reads `"op-sqlite":
{ "sqlcipher": true }` from `apps/mobile/package.json` (Gradle) and from the root `package.json` (CocoaPods, which
looks above pnpm's store). The key is a random raw key per user in the Keychain or the Keystore
([docs/sync.md](../sync.md#on-the-device)).

| Case | Where | Result |
| --- | --- | --- |
| The release APK builds with op-sqlite, SQLCipher (OpenSSL) and PowerSync's core | Linux, `assembleRelease`, x86_64 | Pass |
| `/dev/database`: op-sqlite loads, PowerSync's extension and `APP_SCHEMA` open on a file keyed with SQLCipher, `PRAGMA cipher_version` answers, and the file does not open without the key | Android 15 emulator (x86_64), the local preview build, `scripts/opens-on-android.sh` | Pass: `powersync 0.5.5/06ed37df, sqlcipher 4.19.0 community` |
| The same check in CI | `mobile-build.yml`: Android emulator (screen), iOS simulator on an iPhone and an iPad (a `dawwen-check-request` file and a restart; the file it leaves is not plain SQLite) | Pass: Android shows the same line; iOS leaves an encrypted file (4096 bytes) on both. iOS asks with a file because the simulator answers `dawwen://dev/database` with an "Open in …?" prompt |
| Sign-in by code, token, the stream over a WebSocket (`powersync-react-native react-native/0.88 android/35`), first checkpoint, `devices.locale` | Android 15 emulator, development build with Metro, against `pnpm dev` through `adb reverse` | Pass; the indicator shows synced |
| A theme chosen on the phone: `settings.update` from `android-0` is `applied`; a theme changed in Postgres shows on the phone within seconds | the same | Pass |
| Offline: quit and reopen the app, which shows the stored theme from its file and "offline"; a theme chosen then shows "offline · 1 change waiting", and back online the command uploads (`offline_delay_ms` 14 254) and the indicator shows synced. A change still queued when the app quits was not tried | the same (the API and PowerSync cut by removing the `adb reverse` ports) | Pass |
| The user's file and its WAL on the emulator: `sqlite3` says "file is not a database"; no table name, command name or email in clear | the same, `run-as` | Pass |
| An iPhone or iPad against a server; first-sync time; a real Android phone | — | Not run: needs the devices (checklist) |

## Desktop on Linux

The desktop app is the web build in WebKitGTK 2.52.6 (Tauri 2.13, the `app:build:e2e` build driven over WebDriver),
with the API and PowerSync of `pnpm dev`.

- Sign-in works, and the session is kept in the system keyring.
- **First run (T0.5-01): sync did not start.** The page reported "Cross-origin script load denied by Cross-Origin
  Resource Sharing policy". The spike read it as the worker itself being refused on `tauri://localhost`, and proposed
  serving the pages from another origin.
- **What it really is (T0.5-13).** Tauri answers every file with `Access-Control-Allow-Origin: tauri://localhost`, and
  WebKitGTK starts a module worker, dedicated or shared, from `/@powersync/worker.js`. The refusal comes later, inside
  the **shared** worker: its `import()` of PowerSync's parts (`wa-sqlite-*.js`, `IDBBatchAtomicVFS-*.js`) is refused
  before the request reaches Tauri. A dedicated worker imports the same files. PowerSync picks the shared worker by
  default wherever `SharedWorker` exists and `window.safari` does not, which is the case in WebKitGTK; with an earlier
  start it sometimes won the race, so one run in four synced.
- **The change:** the desktop app opens the database with `enableMultiTabs: false` (a dedicated worker for SQLite, the
  stream in the page). It has one window, so it loses nothing. The stream then runs under the page's CSP, where WebKit
  refused `ws://localhost:8180` under `http://localhost:*`; `scripts/csp.ts` now gives `{sync}` its `ws:`/`wss:`
  address too. No custom protocol, no `tauri-plugin-localhost` (which would serve all notes to any local program on a
  port), and 02 §9.7 unchanged.
- **Result:** `apps/desktop/test/sync.integration.test.ts` signs in, changes the account's theme in Postgres, and the
  window shows it within 2 s, in every run. The database lies in
  `$XDG_DATA_HOME/com.toctive.dawwen/databases/indexeddb/v1/tauri_localhost_0/<hash>/IndexedDB.sqlite3`: the webview
  has no OPFS (`navigator.storage.getDirectory`), so it is IndexedDB.
- macOS serves the app from `tauri://localhost` too, so it most likely needs the same change, which it now has. Windows
  serves it from `http://tauri.localhost`, an ordinary origin; WebView2 has OPFS. Both are on the owner's checklist.

## Checklist for the owner

These legs need devices that this computer does not have. Each one is a go when every line passes.

**iOS and Android** (the app has the client since T0.5-07; the emulator and the simulator ran only the database check,
without a server, see [Phones](#phones)). On an iPhone and on an Android phone:

- [ ] `dawwen://dev/database` on a development or preview build shows `database-check: ok, powersync …, sqlcipher …`.
- [ ] Sign in on a development build (docs/dev-setup.md, "On a phone": `adb reverse tcp:8180 tcp:8180`, or PowerSync
      passed on to the Wi-Fi for an iPhone) against `pnpm dev`; the theme set on the web arrives, and the sync indicator
      shows synced.
- [ ] Airplane mode: change the theme and the language, quit and reopen the app: both stay, and the indicator counts the
      waiting changes.
- [ ] Back online: the web app shows the same theme within seconds; `sync_commands` has the commands as `applied`, and
      `devices.locale` of the phone has the new language.
- [ ] Lock the phone for a few minutes and unlock it: the app syncs again without a new sign-in.
- [ ] 50 000 workspaces in the tenant (the SQL of the integration test): time the first sync after sign-in, on Wi-Fi
      and on a 4G profile (< 60 s, 06-quality).
- [ ] SQLCipher: copy the database out (Android: `adb exec-out run-as com.toctive.dawwen.dev cat
      files/dawwen-<user id>.db > phone.db`; iOS: Xcode → Devices and Simulators → Download Container, then
      `AppData/Documents/`); `sqlite3 phone.db .tables` says "file is not a database". The key is only in the Keychain
      or the Keystore (`dawwen.database-key.<user id>`; T0.5-12).
- [ ] Sign out and in as another user: the second user gets a file and a key of their own; signing in again as the
      first one shows their rows offline.
- [ ] iOS: restore a backup of the phone to another iPhone (or delete the Keychain item): the app starts a new database
      and syncs again instead of failing, the old file lies in Documents as `dawwen-<user>.db.orphaned-<time>`, and the
      sync status says once that edits made before that day and not yet synced could not be recovered.

**Windows desktop** (WebView2, `http://tauri.localhost`):

- [ ] `pnpm --filter @dawwen/desktop app:dev` against `pnpm dev`: sign in, the theme set on the web arrives.
- [ ] Quit, go offline, start again: the app opens with the stored rows; back online it catches up.
- [ ] 50 000 workspaces: time the first sync.
- [ ] The database is in OPFS below `%LOCALAPPDATA%\com.toctive.dawwen\EBWebView\` (docs/desktop.md, "Where the
      database lies"); correct the doc if it is elsewhere.

**macOS desktop** (WKWebView, `tauri://localhost`): the same four lines; the database is expected below
`~/Library/WebKit/com.toctive.dawwen/WebsiteData/`. If sync does not start, copy the console of the window (Safari →
Develop → the app): a refusal of a worker or of `wss:` there is the case of [Desktop on Linux](#desktop-on-linux).

**Safari on macOS and iOS** (T0.5-13):

- [ ] Signed in in a Safari tab, the home screen shows the 7-day warning; after "Add to Dock" or "Add to Home Screen" the
      installed app does not, and syncs.
- [ ] Two Safari tabs: change the theme in one, the other follows.

## Go or no-go for the web

**Go for the web.** In Chromium and Firefox, PowerSync's web SDK opens its SQLite in the worker, takes the token, follows
the stream across a loss of PowerSync, and syncs 50 000 rows within the budget on a local network. The write path of §3.4
(the same `Repo`, outbox and contract as the other platforms: offline writes, upload, rollback, id remap, kept commands)
ran on PowerSync's SQLite in Node, not yet in a browser: a browser test that writes offline and uploads is still to
come (T0.5-07). The fallback client (`T0.5-23`, `T0.5-24`) does not start. Watch the first-sync time with OPFS and a 4G
profile (T0.5-13).

**Desktop: go on Linux.** The failure was the shared worker, not the origin of the pages, and the app works around it
without a change to the shell (above). macOS and Windows: the owner's checklist.
