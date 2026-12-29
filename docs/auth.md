# Sign-in and tenant isolation

How the API knows who calls it, and how the database keeps each tenant's rows apart
([02-architecture](plan/02-architecture.md) §4.2, §9.2, ADR-06). Routes, request bodies and answers are in
[the API guide](api.md); this page explains how the pieces fit together and the rules for new code.

## Architecture

Everything about sign-in lives in `apps/api/src/auth/` and runs with its own database role:

| Part | File | What it does |
| --- | --- | --- |
| Magic link and code | `magic-link.ts` | Mails a link and a code, checks them, creates the account in `invite`/`open` sign-up modes. |
| Sessions | `sessions.ts` | Creates the device and its session, rotates refresh tokens, detects a copied refresh token, revokes devices, raises the new-device alert. |
| Tokens | `keys.ts` | Signs and verifies the access tokens (RS256) and publishes the JWKS. |
| Guards | `session.guard.ts`, `probe.guard.ts`, `step-up.guard.ts` | Check the access token, the probe credential and the freshness of a step-up. |
| Step-up | `step-up.ts` | Asks for, checks and records a fresh proof of presence; sends the notice of a covered change. |
| Passkeys | `passkeys.ts` | WebAuthn: registers passkeys, signs in with them and proves Level 2 with them. |
| Probe credential | `probe.ts` | The machine credential of a synthetic tenant ([06-quality](plan/06-quality.md) §2.7.1). |
| Owner mail | `alerts.ts` | Prepares security mails inside a transaction and sends them after it commits. |
| Security pushes | `push.ts` | The interface to the user's other devices. Nothing is delivered until the push channel exists (F4.3). |
| Audit | `audit.ts` | Writes `security_events`. |
| Admin CLI | `admin.ts`, `../cli.ts` | `pnpm dawwen admin:*`: the owner bootstrap, invites and probe credentials. |

The rest of the API connects as `dawwen_app` (`DATABASE_URL`, the `DATABASE` provider of `DatabaseModule`) and never sees
sign-in data. Sign-in connects as **`dawwen_auth`**
(`AUTH_DATABASE_URL`) through `createAuthDatabase`, which has two ways in:

- `withTenant({ tenantId, userId }, work)` sets `app.tenant_id` and `app.user_id` for one transaction (`SET LOCAL`), like
  every other part of the API. Without it, a query on a tenant table fails instead of returning nothing.
- `withLookup(key, work)` is for the moment before the tenant is known. It is read-only and sets `app.lookup_key`. The
  `lookup` policy then shows `dawwen_auth` only the rows whose key equals that value: a user by email, a magic link by
  its token hash, a passkey by its credential id. It cannot list the rows of every tenant.

Some keys must be resolved to a tenant without any visible row: a refresh token (`resolve_refresh`) and a probe
credential (`resolve_capture_credential`). Each is a `SECURITY DEFINER` function that takes a hash, returns the tenant
and the row id, and may be called only by `dawwen_auth`. `pnpm db:lint` refuses any other `SECURITY DEFINER` function,
and refuses these two with other callers or another `search_path`.

A request is identified in this order:

1. `ProbeGate` (global) handles `Bearer dwp_…` and nothing else. The credential works only on routes marked
   `@AllowProbe()`.
2. `SessionGuard` checks an access token for the audience `api` and that its device still has a live session, then sets
   `request.auth` to the token's claims. `AuthModule` is global, so a feature module puts `@UseGuards(SessionGuard)` on
   its routes without importing it. The handler reads the claims with `@Auth()`, or with `@CurrentDevice()` as the
   `DeviceSession` that commands take (`POST /v1/sync/upload` does). There is no other way to find who sends a request.
3. `@StepUp(rule, action)` additionally requires a proof of presence from the last 5 minutes. A command declares the
   same with `stepUp`, and such a command is never `clientCallable`.

## Tokens and secrets

| What | Lives | Where it is kept | How it is found |
| --- | --- | --- | --- |
| Access token (JWT, RS256) | 10 minutes | Not stored | Signature, `aud`, `exp`, then the device's live session |
| Refresh token | 60 days after its last use; changes at every refresh | SHA-256 in `auth_sessions`; a refresh ends the row and starts the next one | `resolve_refresh` |
| Magic link token | 15 minutes, once | SHA-256 in `auth_verifications` | `withLookup` on the hash |
| Sign-in code | 15 minutes, 5 tries | HMAC bound to its link row | With the nonce of its request |
| Step-up code | 15 minutes, 5 tries, one device | HMAC in an `auth_verifications` row with purpose `step_up` | By user, bound to the device |
| Passkey challenge | 5 minutes, once, also when the answer is wrong | SHA-256 in `auth_challenges` | By hash; adding a passkey and step-up are bound to the user and device, sign-in belongs to the system tenant |
| Passkey | Until removed | The public key, sign counter and transports in `auth_passkeys` | `withLookup` on the credential id |
| Probe credential `dwp_…` | 90 days; the old one 24 h more after a rotation | SHA-256 on a `devices` row with `scope='probe'` | `resolve_capture_credential` |
| Invite (`admin:invite`) | Up to 14 days | Not stored: an HMAC of the email and expiry | Recomputed |
| New-device revoke token | 7 days | Not stored: an HMAC of tenant, device and expiry | Recomputed |

- A token is 256 random bits (`newSecret`). The database keeps only a hash, so a copy of the database cannot sign in.
  Hashes are compared in constant time (`sameHash`).
- `AUTH_HASH_KEY` keys every HMAC: codes, invites, revoke tokens, and the email and IP hashes in `security_events`.
  Changing it ends unused invites, codes and revoke tokens, and starts new email/IP hashes. Sessions are not affected.
- `JWT_SIGNING_KEY_PEM`, `JWT_SIGNING_KID` and `JWT_PUBLIC_KEYS` are the signing key and the published keys; see
  [the API guide](api.md#tokens). PowerSync accepts only tokens with audience `powersync`, and the API only `api`.
- Never log a token, a code, a hash or an email, and never keep one in clear in the database.

### What a stolen token can do

- **Access token:** at most 10 minutes. Revoking the device ends it at the next request, because `SessionGuard` checks the
  session too.
- **Refresh token:** used twice after the 30-second grace, it ends every session of the device and mails the owner. The
  app signs in again and keeps its data (`wipe: false`).
- **New device:** a sign-in on a new device alerts the user's other devices, which can revoke it with one tap
  (`wipe: true`).

### Passkeys

A passkey is a WebAuthn credential of the relying party `WEBAUTHN_RP_ID` (by default the host of `WEB_ORIGIN`;
`dawwen.toctive.com` in production, D-014). The database keeps only its public key, so a copy of it signs nobody in.

- A challenge is consumed in its own transaction before the answer is checked, so a wrong answer uses it up too.
- The sign counter must grow. A conditional update also refuses two uses of one counter value at the same moment.
- Adding the first passkey needs Level 1 (the emailed code on the web); adding another and removing one need Level 2,
  so a stolen mailbox cannot replace the passkeys. Once a passkey exists, every `'adaptive'` change needs it too.
  A web-only user who loses their only passkey can therefore not remove it or pass Level 2 until push-approve (F4.3)
  or the recovery path of T0.4-19 exists.
- Events: `auth.passkey_registered`, `auth.passkey_removed`, `auth.sign_in` with `method: "passkey"`,
  `auth.sign_in_failed` (`reason`: `challenge`, `assertion` or `counter`) and `auth.step_up_verified`/`_failed` with
  `method: "passkey"`.

## App lock

The app asks for biometrics or the device passcode after it was in the background for a while (F0.4, D-045). The code
is in `apps/mobile/src/lock/`.

| | Phone (iOS, Android) | Desktop | Web |
| --- | --- | --- | --- |
| Prompt | `expo-local-authentication`: Face ID, Touch ID, fingerprint, falling back to the device passcode | The system (`docs/desktop.md`) | None: no OS biometric API |
| Record | Keychain/Keystore (`dawwen.lock`, this device only) | System keychain (`lock`) | — |
| Background | The app is not `active` | The window is hidden, or another app has the focus | — |
| App switcher | A blank cover from `inactive` (iOS); Android 13+ refuses the picture (`plugins/private-recents.ts`), older Android sees the cover if it is drawn in time | The cover while hidden | — |

- **Setting.** The account's default is `user_settings.security_prefs.app_lock` / `app_lock_after_min` (on, 5 minutes),
  changed with step-up. Each device may override it (immediately, 1, 5 or 15 minutes, off) "on this device only"; the
  override lives in the lock record and never syncs. Off, or a longer wait, asks for the prompt first.
- **The timer survives a killed app.** When the app goes to the background it writes the time and whether it was locked.
  A cold start reads it and locks when the time is up, when the app was locked, when the record is missing or unreadable,
  when the clock went backwards, or when the app ended without going to the background first.
- **Nothing shows under the lock.** The screens of the account are not rendered at all until it opens (`app/_layout.tsx`),
  so no note can show through, be read by a screen reader, or be queried. A sign-in opens the lock.
- **Capture without unlocking.** Screens listed in `LOCK_FREE_SCREENS` (the record button overlay and quick capture, F1.1)
  stay rendered while locked. They read `useAppLock().status` and show no title, Inbox or reply until it is `unlocked`.
- **No screen lock on the device** (or no polkit action on Linux): the app cannot lock, so it does not, and Settings says
  why. A prompt that answers "unavailable" opens the app only when the device confirms it has no screen lock any more
  (a removed passcode); a busy sensor, a killed polkit agent or a D-Bus timeout keeps it locked.
  A check that throws counts as a device that can lock, a device that could not lock is checked again at every resume,
  and the stored lock is kept for when it can.
- **A background during the start-up read** never shortens the stored absence: the decision uses the stored time, and
  if the app is still away the absence keeps counting from the older time.
- **The prompt of the setting** does not stop the timer: only the unlock prompt of a locked app does, because the
  system's passcode screen sends the app to the background.

## Security events

Every sign-in decision writes one row of `security_events`, with hashed email and IP. A change and its event share a
transaction. The one exception is `auth.new_device_sign_in`, which is written after the sign-in commits, because it
records whether the push went out. The kinds are defined in `packages/core` (`securityEventKindSchema`). A new refusal
or a new security change needs its own event and a test that reads it.

Mails to the owner are prepared in the transaction and sent after the commit, so a rollback never sends a mail about
something that did not happen. Work after a commit (mails, pushes, the new-device event, the step-up notice) never fails
the request: a failure is logged.

## Rules for a new table

`pnpm db:lint` runs in CI against a migrated database and fails a table that breaks one of these rules. They also
apply to sign-in tables.

1. **A tenant.** Every table has `tenant_id uuid NOT NULL` (the table `tenants` uses `id`). Every foreign key to a
   table with a tenant starts with `tenant_id`, so a row can never point into another tenant.
2. **Row-level security on, with a policy from `packages/db/src/schema/policies.ts`.** Do not write a policy by hand:
   - `tenantPolicy`: the usual one. A query without a tenant fails.
   - `authPolicies(tenant, key, type)`: only for a table that sign-in must read before the tenant is known. It adds the
     `lookup` policy, which `dawwen_auth` sees only for rows whose key equals `app.lookup_key`. The column joins
     `LOOKUPS` in `lint.ts`.
   - `systemReadablePolicies`: reference data shared by all tenants, as rows of the system tenant. The table joins
     `SHARED` in `lint.ts`.
3. **Rights in `packages/db/src/access.ts`.** `TABLE_ACCESS` lists what each role may do; the migration applies it and
   the lint checks that nothing more was granted. `dawwen_app` never gets sign-in tables (`auth_*`), and nobody but
   `dawwen_ops` may delete from history or audit tables.
4. **Owned by `dawwen_owner`**, created by a migration. Runtime roles have no `CREATE` and no default privileges.
5. **No new `SECURITY DEFINER` function**, except a routing lookup reviewed under §2.1.1. Add it to `ROUTING_LOOKUPS` in
   `lint.ts` with its only caller, `SET search_path = pg_catalog, public`, and `REVOKE … FROM PUBLIC`.
6. **What reaches devices** is decided only by `packages/db/src/registry.ts`. Sign-in tables never have `sync`.
7. **Migrations only add.** A new constraint or trigger on an existing table needs the `contract` label; see
   [Change the database schema](dev-setup.md#change-the-database-schema).

The row-level security suite then covers the table by itself (see [Security test suites](#security-test-suites)).

## Security test suites

Three suites prove tenant isolation and the rules of sign-in (T0.4-11), and a fourth the commands that devices upload
(T0.5-09). They run in CI's integration job with the
other `*.integration.test.ts` files, each on its own throwaway Postgres (about 10 seconds each).

| Suite | File | What it proves |
| --- | --- | --- |
| Row-level security | `packages/db/src/rls.integration.test.ts` | For every table and every runtime role: tenant A cannot read, change, delete, add or move rows of tenant B; sign-in lookups find only the row of their key; each routing lookup (`resolve_*`) maps a key to its own tenant only. |
| Cross-tenant routes | `apps/api/src/security/route-fuzz.integration.test.ts` | Every route, attacked by tenant B with tenant A's ids: nothing of A leaks or changes. Session routes refuse a PowerSync token, forged tokens and mixed claims; the probe credential works only on `@AllowProbe()` routes; `@StepUp` routes need a fresh proof, and Level 2 never takes an email code. |
| Sign-in abuse | `apps/api/src/security/auth-abuse.integration.test.ts` | What the suites next to the code in `apps/api/src/auth` do not cover yet, and a `todo` for every case that waits for another task. |
| Uploaded commands | `apps/api/src/security/command-fuzz.integration.test.ts` | Every `clientCallable` command of the registry, sent by tenant B with malformed arguments, tenant A's ids, server-owned columns, oversized and deeply nested payloads and replayed ids: nothing of A changes or leaks, and a bad command is refused alone. A new command needs an entry in `testing/commands.ts` ([sync](sync.md#add-a-command-that-runs-offline)). |

The suites next to the code cover the rest of T0.4-11: code limits, the 24-hour code lock and the nonce
(`magic-link.integration.test.ts`), refresh reuse without a wipe (`sessions.integration.test.ts`), the bare GET of a link
(`magic-link.integration.test.ts`), step-up and the new-device alert (`step-up.integration.test.ts`), and the probe
credential (`probe.integration.test.ts`).

### A new table

Nothing to do. The suite reads the tables, columns and foreign keys from the migrated database and makes one row per
tenant from them. If a CHECK constraint or trigger refuses the made-up values, the suite fails with the name of the
constraint: add the few values it needs to `OVERRIDES` in `rls.integration.test.ts`. A table that sign-in finds before the
tenant (`authPolicies`) also needs its key column in `LOOKUP_KEYS`, and a new routing lookup an entry in `ROUTING`; the
suite fails until they are there.

### A new route

The route suite lists every route from Nest's own routing metadata, checks that Fastify serves no other route (one that a
plugin or `fastify.get` adds would escape the suite), and fails until the route has an entry in
`apps/api/src/security/testing/routes.ts`, keyed by method and path as Fastify serves it:

```ts
'GET /v1/items/:id': {
  access: 'session',
  // The attacker's request, naming the victim's things wherever the route takes an id.
  attack: ({ victimIds }) => ({ params: { id: victimIds[0] ?? '' } }),
  answers: [404], // the default: a foreign id is not found (AC 3)
},
```

- `access` must match the route: `session` when it has `SessionGuard` (or `@StepUp`), otherwise `public` with a `why`.
  A route without a session is a decision that the entry records.
- `attack(world)` returns `params`, `query`, `payload` and `headers`. `world` has the victim (tenant A) and the
  attacker (tenant B), each with a signed-in device, `victimIds` (every `id` of every row of tenant A, read from the
  database, so ids of a new feature's tables are there once a row exists) and `signInCode()` for a route that needs a
  fresh code. Seed the rows your route reads in the suite's `beforeAll`, so that `victimIds` contains them.
- The harness sends the attack and its variants: each UUID of the request in turn replaced by each id of tenant A, and
  the request with `tenant_id`, `user_id` and `device_id` of tenant A added. The attack must get one of `answers`; a
  variant may also get 400, 401 or 404.
- No answer may contain an id, the email or a canary text of tenant A (a workspace name, a display name) that the
  request did not send; no row of tenant A may change; no mail or push may go to tenant A.
- **No existence oracle.** Each variant with an id of tenant A is sent beside the same request with a random id that
  exists nowhere, and both must get the same status and the same body, ids aside. A route that cannot avoid answering
  differently says why in `oracle`; then only the status is compared. Two have one: `POST /v1/sync/upload`, because
  command ids are global primary keys, so another tenant's command id is `E_ALREADY_EXISTS` where an unknown id is
  applied; and, in the command fuzz, `workspace.create`, whose id names the new row, so an id of another tenant's
  workspace is refused where an unknown one is applied. Both are accepted: ids are random UUIDv7, and nothing of the
  other row is shown. The command fuzz then only checks that such an answer is a refusal.
- A route that refuses a foreign id inside a `200`, like the per-command outcomes of `POST /v1/sync/upload`, lists `200`
  in `answers`: the leak and change checks prove the refusal.

Agent tools and sync streams join the same way when they exist (06-quality §1): an agent tool through the agent's
route, a sync stream through a test that a second tenant's rows never reach the first device.

## Running it

- Sign-up is `closed` by default, and production accepts nothing else (`DAWWEN_SIGNUP_MODE`, see
  [Sign-up](api.md#sign-up)). The owner's account is created from the command line: see the
  [owner bootstrap runbook](ops/owner-bootstrap.md).
- Settings: `DATABASE_URL` (the rest of the API), `AUTH_DATABASE_URL`, `AUTH_HASH_KEY`, `WEB_ORIGIN`, the `JWT_*` keys and `RESEND_API_KEY` (mail). The full
  list with defaults is in `apps/api/.env.example`.
