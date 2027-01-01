# Development setup

You need:

- Node 26
- pnpm: `npm install --global pnpm`; it switches to the version this repository pins
- Docker with Compose

Xcode, the Android SDK and Rust are only needed for native builds, not to start.

## Start

```sh
pnpm install
pnpm dev
```

`pnpm dev` does everything in order, and you can run it again at any time:

1. Creates `apps/*/.env` from `.env.example` where it is missing. It never changes an existing file.
2. Starts Postgres in Docker and waits until it is ready.
3. Migrates the database and adds sample data: one made-up account with three workspaces, and in the restaurant a project with three items and a tag.
4. Starts PowerSync, the sync service, and Garage, the object store, in Docker.
5. Prepares the object store: gives its node a role in the layout, and creates the bucket `dawwen-dev` and a key that
   may read and write it (`pnpm dev:objectstore`). It adds only what is missing.
6. Starts the API, the worker and the web app, and rebuilds them when you change code.

Signed in, the home screen lists the workspaces of the account. They come from the device's own database, which
PowerSync fills: the sample account has three, «مطعم زايد», «Toctive» and «شخصي».

| What     | Address                                                                |
| -------- | ---------------------------------------------------------------------- |
| Web app  | http://localhost:8081                                                  |
| API      | http://localhost:8080/healthz                                          |
| Postgres | `postgres://dawwen_owner:dawwen_owner@localhost:54329/dawwen`; administrator: `pnpm dev:compose exec postgres psql dawwen` |
| PowerSync | http://localhost:8180/probes/liveness                                 |
| Object store (S3 API) | http://localhost:3900, path-style (`http://localhost:3900/dawwen-dev/<key>`), region `garage` |

AI is faked by default (`AI_FAKE=1`), so nothing needs a key or costs money.

**The key of the object store** is the same on every computer and is public, like the passwords of Postgres here:
access key `GK000000000000000000000000`, secret key 64 zeros (`DEV_OBJECT_STORE` in `tools/scripts/dev-objectstore.ts`).
The store answers only on this computer. The API and the worker do not use the object store yet; the uploads of F1.2
add their settings. Production and staging get their buckets and keys from T0.6-05, never these.

**Sign in** with the email of the sample account, `owner@example.com`. Without `RESEND_API_KEY` the API sends no mail: it
prints it in its terminal, with the 6-digit code and the link.

## Commands

| Command           | What it does                                          |
| ----------------- | ----------------------------------------------------- |
| `pnpm db:migrate` | Migrates the development database and loads the AI models |
| `pnpm db:lint` | Checks that every table is isolated by tenant |
| `pnpm ai:catalog` | Updates the list of AI models ([how models are chosen](ai-models.md)) |
| `pnpm db:seed` | Adds the sample data again and keeps your changes ([synthetic tenant](#synthetic-tenants)) |
| `pnpm dev:objectstore` | Prepares the object store again: layout, bucket and key, where they are missing |
| `pnpm dev:smoke` | Checks `pnpm dev` from start to the workspace list ([below](#check-pnpm-dev)) |
| `pnpm prayer:golden` | Writes the golden prayer timetable again ([below](#prayer-times-on-every-engine)) |
| `pnpm web:budget` | Checks the JavaScript of the web app's first route against its budget ([below](#performance-budgets)) |
| `pnpm sync:config` | Writes the sync rules and the tables on devices after a change to the schema |
| `pnpm i18n` | Checks the interface texts and generates their types |
| `pnpm dev:stop`   | Stops the services in Docker and keeps the data       |
| `pnpm dev:reset`  | Removes the services in Docker **and deletes their data** |
| `pnpm dev:compose <command>` | Runs `docker compose` on the local stack, such as `pnpm dev:compose logs postgres` |
| `pnpm chaos` | Breaks a stack of its own on purpose and checks that it survives ([chaos suite](qa/chaos.md)) |

## Check `pnpm dev`

`pnpm dev:smoke` (`tools/scripts/dev-smoke.ts`) does what a new contributor does, and fails when it takes longer than
5 minutes (F0.1 AC 1):

1. Starts `pnpm dev` and writes its output to `apps/mobile/build/dev-smoke/pnpm-dev.log`.
2. Waits for `/healthz` of the API, the liveness probe of PowerSync, the line "Job queue started" of the worker and the
   web app, and writes, reads and deletes an object in `dawwen-dev` with the key of development.
3. Signs in as `owner@example.com` in Chromium, in Arabic, with the code that the API printed, and checks that the three
   sample workspaces show, in their order and from right to left (`apps/mobile/dev-smoke`).
4. Stops `pnpm dev`. The services in Docker keep running, as after `pnpm dev`.

It needs the ports of `pnpm dev`, so stop a running `pnpm dev` first. Install the browser once with
`pnpm --filter @dawwen/mobile exec playwright install chromium`. In CI, the job "pnpm dev from a clean checkout" of
`ci.yml` runs it for every change on a new runner, so the 5 minutes include the first build of the Postgres image and of
the packages; a failed run keeps the log and the trace of the browser.

## End-to-end tests

`pnpm e2e` signs in on the web app in Chromium, Firefox and WebKit, each in Arabic and in English, and checks that the
account's settings and workspaces reach the page through PowerSync (`apps/mobile/e2e`).
It runs against the stack of production on this computer, `infra/compose/compose.e2e.yml`: every service, from images
built from the checkout, with the fake AI providers (`AI_FAKE=1`). An `edge` service in front stands in for the proxy of
Coolify, with HTTPS on `https://localhost:8090` (API), `https://localhost:8091` (web) and `https://localhost:8092`
(PowerSync) and a certificate that only the tests accept. Chromium starts with `--ignore-certificate-errors`, because
the shared worker that holds PowerSync's stream does not follow Playwright's `ignoreHTTPSErrors`. Its ports and the Compose project `dawwen-e2e` differ from those of `pnpm dev`, so both can run at once.

The tests add each owner with `admin:bootstrap` in the `api` container, read the code and the link from the mails that the
API prints in its log, and restart `api` once per browser and language, because its sign-in limits count per address
and are kept in memory. The restarted API has new signing keys, so the sync spec restarts `powersync` too, which would
otherwise wait a while before it asks for unknown keys. It changes settings straight in Postgres, as another device
would, and stops `powersync` to take the connection away: the browser's offline mode leaves an open stream alone.

```sh
pnpm --filter @dawwen/mobile exec playwright install chromium firefox webkit  # once; on Linux add --with-deps
pnpm e2e                                  # builds the images (about 5 minutes the first time), runs every project
pnpm e2e --project chromium-ar            # one engine in one language: <chromium|firefox|webkit>-<ar|en>
E2E_BUILD=0 E2E_KEEP=1 pnpm e2e           # the images that are there; leave the stack running afterwards
pnpm e2e:compose logs api                 # any `docker compose` command on that stack; `down --volumes` removes it
```

**WebKit runs without JavaScriptCore's optimizing wasm tier** (`JSC_useOMGJIT=false` in `e2e/playwright.config.ts`).
Playwright's WebKit has no OPFS, so the app keeps its database in IndexedDB, which needs wa-sqlite's asyncify build. The
optimizing tier compiles that build on two threads for about 15 s after every page load and goes on after the next
load, so each `goto` or `reload` added two busy cores; on CI's four, shared with the stack, the next page's database
worker waited more than 5 s before SQLite opened, asked for no sync token, and synced rows never arrived. The
baseline tier runs the same code. Where a browser has OPFS (Chromium, Firefox, Safari outside private windows), the app
uses wa-sqlite's smaller synchronous build instead.

Without `E2E_KEEP=1` the run removes the stack and its data at the end. A failed test leaves a trace in
`apps/mobile/build/e2e`: `pnpm --filter @dawwen/mobile exec playwright show-trace <file>`.

**The security policy (F0.7 AC 13, T0.7-28).** The `web` image sends the policy of `infra/web/csp.json`, so every test
runs under it. The stack builds the image with `CSP_REPORT_URI`, so browsers also send a report of every violation,
including one inside PowerSync's workers, which no page hears, to `csp-reports` behind `edge`
(`https://localhost:8091/csp-report`). `cspGuard` of `e2e/fixtures.ts` fails a test when a page reports a violation or
the collector got a report. `e2e/csp.spec.ts` checks that the header is exactly that policy, that a violation inside a
worker reaches the collector, that PowerSync's worker opens its database, and that a theme chosen offline (the page
offline, `powersync` stopped) reaches Postgres once the device is back. WebKit sends no report from a worker: a
dedicated worker's refusal still reaches the page's console, which the guard reads, but one in a shared worker, where
PowerSync runs, reaches neither, so in WebKit it shows only as a sync that never completes. When a test fails on a violation, change the code
that needs it, or `csp.json` with a reason in the pull request.

In CI, `web-e2e.yml` builds the images once and runs one job for each engine and language, each with a stack of its own;
`ci.yml` calls it for every change and `nightly.yml` every night. A failed job uploads the traces, the HTML report and the
log of the stack.

### Flaky tests

A test that fails and then passes on the retry is flaky (06-quality §2.6). CI retries a browser test once; unit and
integration tests are never retried. Every night, `nightly.yml` collects the tests that passed only on the retry
(`pnpm quarantine flaky`) and opens an issue with the label `flaky` for each, or comments on its open issue. The issue
proposes an entry for `apps/mobile/e2e/quarantine.json`:

```json
{ "test": "sign-in.spec.ts › [F0.4-AC7] the emailed code signs in on the browser that asked", "issue": 123, "since": "2027-01-04", "until": "2027-01-11" }
```

`test` is the file and the titles, as in the report. Add the entry in a pull request to quarantine the test: the jobs
that block skip it (`QUARANTINE=skip`), and the job "Quarantined tests" of `web-e2e.yml` runs it without blocking
(`QUARANTINE=only`). Locally, without `QUARANTINE`, every test runs. Fix or delete the test by `until`, at most 7 days
later, and remove the entry; from the day after, `nightly.yml` reports the entry as a failure. `pnpm check` checks the
file.

## Prayer times on every engine

`core/time/prayer.ts` is checked against a golden timetable of Cairo, Alexandria and Aswan
(`packages/testing/src/prayer/fixtures/timetable.gen.ts`, F5.6, T5.6-08): 26 days, among them the days Egypt's clocks
move, Ramadan days and the four days of SPIKE-09 whose newspaper times it also carries. Its times come from a second
implementation that shares no code with `adhan` (`tools/scripts/prayer-golden.ts`: NOAA's solar equations with the
Egyptian method), so the file is not a snapshot of our own output. A computed time may differ by ±1 minute (F5.6 AC 1).
`pnpm prayer:golden` writes the file again after a change to the script or its list of days; a unit test fails when it
is stale. `@dawwen/testing/prayer` holds the checks themselves, in plain ECMAScript, so every engine runs the same ones.

`pnpm --filter @dawwen/mobile parity` bundles `packages/core` with those checks and runs the bundle in Node and in
Chromium, Firefox and WebKit, in four time zones, and fails when an engine misses the golden timetable or gives a single
instant that Node does not (F5.6 AC 2). It needs no stack and no app build; install the browsers as for the end-to-end
tests. The job "Prayer times in three browser engines" of `ci.yml` runs it for every change. The prayer checks do not
run in Hermes in CI: they run only on a phone, through the on-device core-parity screen of the device harness (T0.7-22).

## The date table in Hermes

`@dawwen/core/time-table` holds the table of F2.4 (T2.4-08): over 300 expressions, each tagged with its rule `R01`…`R21`,
with the answer the resolver must give. Vitest runs it in Node (`packages/core/src/time/table.test.ts`), next to the
property tests of Egypt's clock changes and the Hijri calendar (`properties.test.ts`, fast-check).

`HERMES_BIN=/path/to/hermes pnpm --filter @dawwen/mobile parity:hermes` bundles the table the way Metro would (esbuild,
then the app's Babel preset for Hermes) and runs it in Node and in that Hermes binary. It fails when either engine misses
a case. The Hermes must be the one React Native pins (`react-native/sdks/.hermesv1version`); no release ships its
command-line tool, so the job "Date table in Hermes" of `ci.yml` builds it from source at that tag (about six minutes
the first time, then from the Actions cache, keyed on the runner image and its libicu). The job names the tag and its
commit in `HERMES_TAG` and `HERMES_SHA`, and fails when React Native moves to another Hermes until both are updated.
The property tests pick a new fast-check seed each run and show it in their names; `FC_SEED=<seed>` reruns one.
The command-line Hermes has no `Intl`, so the bundle loads the app's FormatJS fallback (`src/intl-polyfills.native.ts`), as a phone without `Intl` would.

## Which user-day is it

`@dawwen/testing/fixtures/time/user-day` (`packages/testing/src/fixtures/time/user-day.ts`, T5.3-14) is the shared
table for tests that ask which user-day an instant falls on (D-037, D-114). Each row gives an instant with its UTC
offset, the zone, the Fajr of that calendar date and the expected user-day under both `day_rollover` values: 03:30 and
05:10 around a Fajr of 04:52 (F5.3 AC 7), the minute before Fajr and Fajr itself, 23:59/00:00/00:01, noon, both of
Cairo's clock-change nights, summer time, a Ramadan suhoor and the night before Eid. `USER_DAY_CASES` expands every row
under `fajr` and `midnight`, with the rollover instant `userDayAt` returns. Use the rows in E2, E5, E6 and E8 tests
rather than writing new ones; add a row here when a case is missing. `core/time/user-day-fixture.test.ts` runs the
table against `userDayAt` and checks each row's Fajr against `core/time/prayer.ts`.

## Database roles

The API and the worker connect as `dawwen_app`, which cannot change the schema and sees only the rows of the current tenant. Only migrations use `dawwen_owner`.
The roles are those of production, from `infra/postgres/image/roles.sql`, with the public passwords of
`infra/postgres/dev-init.sql`; tests use the same two files. Postgres runs them only when it creates the database. After a
change, run `pnpm dev:compose exec postgres dawwen-roles`, or `pnpm dev:reset` to start again with an empty database.

The first `pnpm dev` builds the Postgres image of `infra/postgres/image`, which takes a minute.

## Synthetic tenants

A tenant with `synthetic = true` holds only made-up data: the sample data of `pnpm db:seed`, demos, the probes on
production and recorded fixtures (02-architecture §2.2). The database keeps it that way:

- Only `dawwen_owner` creates a synthetic tenant, so sign-up never can. `pnpm db:seed` adds the demo tenant to the
  database of `DATABASE_OWNER_URL`, or to the development database when it is not set, and refuses to write into a
  tenant with its id that is not synthetic.
- The flag never changes after the tenant exists, not even for `dawwen_owner`.

Usage, costs and budgets of the `ai` and `whatsapp` scopes leave synthetic tenants out; the `ops` scope reads only them
(06-quality §2.7.1). A job that adds up spend over tenants gets them from `spendTenants(db, scope)` of `@dawwen/db`, as
`dawwen_ops`. Code that may read only made-up data, such as `fixtures:record`, first calls
`assertSyntheticTenants(db, tenantIds)`, which throws `SyntheticTenantError` for a real or unknown tenant.

## Change the database schema

1. Edit the tables in `packages/db/src/schema/`. The value sets of enums are in `packages/core/src/enums.ts`.
2. Run `pnpm --filter @dawwen/db generate --name <what-changes>`. It writes a migration to `packages/db/migrations/`.
   For triggers and data, add `--custom` and write the SQL yourself.
   A new table needs `tenant_id`, a policy from `schema/policies.ts`, foreign keys that start with the tenant, and an
   entry in `packages/db/src/access.ts` with the rights of each role.
   With `sync` in `packages/db/src/registry.ts`, the rows also go to the devices of their user or tenant.
   Give its registry entry an `export` mapping and add the table's line to the
   [export format](export-format.md#adding-a-table): whether it is exported, and how it is imported.
   `pnpm check:export` fails until you do.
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

## On a phone

`.github/workflows/mobile-build.yml` builds the phone and tablet app, without accounts of the stores. It runs for changes to the app
on `main`, for pull requests that change its native part, and by hand with **Run workflow**. The files are at the bottom of the page
of the run, for 14 days. You must be signed in to GitHub.

| Variant | What it is | Files |
|---|---|---|
| `development` | Loads the code from your computer and shows changes at once | `dawwen-development.apk`, `dawwen-development-simulator.tar.gz` |
| `preview` | Runs alone, like the app from a store. Its server does not exist yet | `dawwen-preview.apk`, `dawwen-preview-simulator.tar.gz` |

They have different ids, so both can be on one phone. The workflow opens `preview` in Arabic on an Android emulator, an
iPhone and an iPad, and keeps the pictures (`opened-*`). On iOS it only checks that the app keeps running: look at the picture
(`first-screen.png`). Then it runs the check of the phone's database, which needs no account or server: PowerSync's
SQLite opens an encrypted file with SQLCipher, and the file does not open without its key
([sync](sync.md#on-the-device)). On Android it opens `dawwen://dev/database` and reads the result on the screen. The iOS
simulator asks before it opens a link of the app, and a script cannot answer, so there it puts an empty
`dawwen-check-request` file in the app's documents and starts the app again; the check removes the request, leaves
`dawwen-check.db`, which must not be plain SQLite, and writes its result to `dawwen-check.done` last. The script waits
up to two minutes for that file. Open `dawwen://dev/database` on your own development or preview build
to check a phone; production builds have neither the page nor the request.

Both are signed with the test key of React Native, which is public: somebody else could make an "update" that Android accepts.
Take the files only from this repository, and keep nothing private in these apps.

### Android

1. Open the `.apk` on the phone and allow the browser to install apps. Or connect the phone with USB debugging and run
   `adb install <file>.apk`.
2. For `development`: connect the phone with USB, run `adb reverse tcp:8081 tcp:8081`, `adb reverse tcp:8080 tcp:8080` and,
   for sync, `adb reverse tcp:8180 tcp:8180`, start `pnpm dev`, open the app and enter `http://localhost:8081`.

To build it yourself you need JDK 17 and the Android SDK; the first time takes about 15 minutes and 10 GB:

```sh
pnpm exec turbo run build --filter='@dawwen/mobile^...'
cd apps/mobile
pnpm exec expo prebuild --clean --platform android --no-install
cd android && ./gradlew assembleDebug -PreactNativeArchitectures=arm64-v8a
# the file: app/build/outputs/apk/debug/app-debug.apk
```

`APP_VARIANT` chooses the variant; run `prebuild --clean` again after you change it. `apps/mobile/android` and
`apps/mobile/ios` are generated and not in git: change `app.config.ts` instead.

### iPhone and iPad

GitHub cannot build for a real device without a certificate, so this needs a Mac with Xcode. A free Apple account is enough:

1. Xcode → Settings → Accounts: add the Apple account. It gets a "Personal Team".
2. Connect the device and turn on Settings → Privacy & Security → Developer Mode.
3. Build the packages as above, then in `apps/mobile` run `pnpm exec expo run:ios --device`, and choose the device and the team.
4. Start `pnpm dev` with the device in the same Wi-Fi. `localhost` is the phone itself there, so set `EXPO_PUBLIC_API_URL` in
   `apps/mobile/.env` to the address of the Mac, such as `http://192.168.1.20:8080`. PowerSync of `pnpm dev` answers only
   on the Mac itself (`127.0.0.1:8180`): for sync, pass it on, for example with
   `socat TCP-LISTEN:8181,fork,reuseaddr TCP:127.0.0.1:8180`, and set `EXPO_PUBLIC_POWERSYNC_URL` to
   `http://192.168.1.20:8181`.

With a free account [the app stops after 7 days](https://developer.apple.com/support/compare-memberships/) and must be installed
again, on at most 3 devices. Push notifications, Siri and links from web pages
[do not work](https://developer.apple.com/help/account/reference/supported-capabilities-ios/); App Groups, for widgets, do.

For the simulator, on a Mac with an Apple processor, unpack the `.tar.gz` and run `xcrun simctl install booted Dawwen.app`.

The steps for real devices follow the documents of Google, Apple and Expo and have not been tried yet.

The app keeps each user's database encrypted in its own documents, with the key in the Keychain or the Keystore
([sync](sync.md#on-the-device)). Deleting the app deletes both on Android; on iOS the Keychain item can outlive the app, and
a new installation uses it for its new, empty file. `sqlite3` cannot open the file: that is the point.

## Performance budgets

The web app has two budgets of [06-quality §5](plan/06-quality.md#5-performance-budgets) (T0.7-19), which the job
"Web performance budgets" of `ci.yml` checks for every change on the Expo web export, served on the runner. Nothing is
uploaded anywhere: the reports are an artifact of the run (`web-budgets`).

- **JavaScript of the first route, gzipped: at most 700 kB** (1 kB = 1,000 bytes). `pnpm web:budget`
  (`tools/scripts/web-budget.ts`) serves `apps/mobile/dist` with the fallback to `index.html` that Caddy has, opens `/`
  in Chromium and adds up the scripts of the export that it fetched until the network was idle: the entry scripts of
  `index.html`, the root layout and the routes that `/` leads to. Expo names its route chunks by hash and loads them
  when the router asks, so a fixed list of files, as size-limit takes, cannot say which belong to the first route.
  In a pull request the job also builds the base branch and measures it the same way; **more than 5 % growth fails**
  unless the pull request has the label `budget-waiver`. The table of scripts is in the job's summary.
  What keeps it down (about 594 kB in December 2026, from 698 kB): Metro bundles whole modules and does not tree-shake,
  so a library that re-exports everything from one index brings all of it. `apps/mobile/metro.config.ts` swaps two
  such indexes in the web build only (`apps/mobile/metro/first-route.ts`, tested by `test/first-route.test.ts`): Zod's
  ~50 languages for English alone (`src/zod-locales.ts`), and the index of libphonenumber-js for its parser with the
  small metadata, which is all `normalizePhone` of `@dawwen/core` takes (`src/phone-numbers.ts`). PowerSync for the
  browser (`@powersync/web` with SQLite) loads with `import()` when the sync starts after sign-in
  (`src/sync/database.ts`). Code that only a later screen needs belongs behind such an `import()` too.
  Since then (about 509 kB at the end of December 2026, from 625 kB):
  - The export splits by route the granular way (`experiments.chunking` in `apps/mobile/app.config.ts`): a module
    that several routes share goes into a chunk for just those routes, not into one `__common` chunk that every page
    loads. Expo falls back to the old way when a worker in the bundle loads code with `import()`, which the default
    build of `@powersync/web` does; the web build therefore takes PowerSync's build for React Native on the web, which
    starts only the app's own workers (`POWERSYNC_FOR_METRO` in `metro/first-route.ts`).
  - Expo Router loads `app/(tabs)/_layout.tsx` at every start to read its `unstable_settings`, also for a visitor on
    the way to sign-in, so in a browser the shell's frame loads with `import()` once the app knows a session
    (`src/shell/tabs-frame.tsx`; phones keep it in their bundle). Not with `React.lazy`: React reveals a Suspense
    boundary that waited no sooner than 300 ms after its fallback, and with Expo Router's own boundaries below it that
    doubled the time to every signed-in page on WebKit. A load that fails is tried again after 1, 2 and 4 s and when
    the browser is back online; then the page says so with a button to try again, and a try that fails while the
    browser is online reloads the page, for a tab left open across a deploy whose old chunks are gone.
  - The root layout imports the leaves it needs, not the indexes: `@dawwen/core/enums`, `/shell`, `/deep-link`,
    `/settings` and `/workspaces`, and `@dawwen/sync/react`. The sync client and the commands behind it load with
    `import()` at the first start of the sync (`src/sync/provider.tsx`).

  `test/first-route.test.ts` walks the imports from the modules of `/` and fails when they reach the index of
  `@dawwen/core`, the sync client or the shell's frame again.
- **LCP ≤ 2.5 s, INP ≤ 200 ms, CLS ≤ 0.1** on a mid-range phone on 4G: Lighthouse CI
  (`apps/mobile/lighthouserc.cjs`) loads `/` three times with Lighthouse's mobile profile (Moto G Power, slow 4G, CPU
  4× slower) and checks the median run. The throttling is applied in the browser: Lighthouse's default simulation
  reports the paint of an unthrottled load for this app, which paints only after its JavaScript ran. A page load has
  no interaction, so Total Blocking Time ≤ 200 ms stands in for INP; INP itself is checked on production pages.
  LCP is only a warning until the first route paints within 2.5 s (about 7 s at T0.7-19, with 577 kB of JavaScript
  to download before the first paint).

```sh
pnpm exec turbo run build --filter=@dawwen/mobile   # the web export in apps/mobile/dist
pnpm --filter @dawwen/scripts exec playwright install chromium  # once
pnpm web:budget                                     # report in apps/mobile/build/web-budget.json
pnpm --filter @dawwen/mobile lighthouse             # needs Chrome; reports in apps/mobile/build/lighthouse
```

## Problems


- **Port 8081 is in use:** set the variable `RCT_METRO_PORT` to another port, for example `8090`, before `pnpm dev`.
- **Port 8080 is in use:** set `PORT` in `apps/api/.env`, and `EXPO_PUBLIC_API_URL` in `apps/mobile/.env` to match.
  PowerSync then cannot read the keys of the API, which it expects on port 8080 (`PS_JWKS_URI` in
  `infra/compose/compose.dev.yml`), so devices cannot sync.
- **PowerSync does not become healthy after an update:** your database was created before the Postgres image of
  `infra/postgres/image`, which makes PowerSync's storage database. Run `pnpm dev:reset`, then `pnpm dev`. This deletes the local data, which is only the sample data.
- **`pnpm db:migrate` says `permission denied to set role "dawwen_reporting_owner"`:** your database is older than the
  roles of `infra/postgres/image/roles.sql`. Run `pnpm dev:compose exec postgres dawwen-roles`, which keeps your data.
- **The worker does not start, or cannot connect to the database:** compare `DATABASE_URL` and `OPS_DATABASE_URL` in `apps/worker/.env` with
  `apps/worker/.env.example`.

## The local stack

Postgres comes from the same Compose file as production, `infra/compose/docker-compose.yml`, with
`infra/compose/compose.dev.yml` on top and the public values of `infra/compose/.env.example`. `pnpm dev` starts
Postgres, PowerSync and Garage there, and prepares Garage with its command line (`docker compose exec objectstore
/garage …`), because its image has no shell for a set-up service; the API, the worker and the app run from the source. `pnpm dev:compose` gives
PowerSync the settings of `infra/powersync/` in your checkout, so restart it after `pnpm sync:config`:
`pnpm dev:services powersync`. PowerSync reads the keys that sign the tokens of devices from the API on this computer.
The nightly `compact` of PowerSync does not run in development; `pnpm dev:services powersync-compact` starts it like
on the server.
The whole stack, with the images of a commit, is described in [the server stack](infra.md#run-the-whole-stack-locally).

## Not there yet

- People join the sample data with their screens (T4.4-05).
- The workspaces show as a list only; the app cannot create, change or open one until F4.1.
