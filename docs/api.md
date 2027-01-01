# API

`apps/api` is NestJS on Fastify ([02-architecture](plan/02-architecture.md) §4). Routes start with `/v1`; only `/healthz`
does not.

## Add a route

```ts
export class RenameDto extends createZodDto(z.strictObject({ name: z.string().min(1) })) {}

@Post(':id/name')
@ApiOperation({ operationId: 'renameTag', summary: 'Rename a tag' })
@ZodResponse({ status: 200, type: TagDto })
rename(@Param('id') id: string, @Body() body: RenameDto) { … }
```

1. Describe the body, the query and the answer with zod. Requests are checked before your code runs, and an answer loses
   every field that its schema does not have.
2. Run `pnpm api-client`. It writes `packages/api-client/openapi.json` and `src/schema.gen.ts`; commit both. CI fails when
   they do not match the API (`pnpm check:api-client`).

## Errors

Every error has one format, `application/problem+json` (RFC 9457), described by `problemSchema` in `packages/core`:

```json
{
  "type": "about:blank",
  "title": "Bad Request",
  "status": 400,
  "code": "E_INVALID_REQUEST",
  "request_id": "0b0e7c1e-6f3a-4f0e-9a51-3f1f0f6f8a11",
  "fields": ["title"]
}
```

- Throw `new ApiError(code, { fields, retryAfterSeconds })`. A `CommandError` of `packages/core` is answered too. The HTTP
  status follows from the code (`apps/api/src/problem/problem.filter.ts`).
- Refusals of Nest and Fastify, such as a body of the wrong type, keep their status and get the nearest code.
- Everything else that is thrown is a bug: it is logged and answered as `E_INTERNAL`, without details.
- `fields` says where the request is wrong, never what it said. An entry of a record whose key is not a plain name is `*`.
- A new code goes into `ERROR_CODES` and needs its text in both languages: see [i18n](i18n.md).
- An error after a stream has started cuts the connection, because the status is already sent.

## Tokens

How sign-in, tokens and tenant isolation fit together, and the rules for a new table, are in [auth.md](auth.md).

The API signs two kinds of RS256 JWT, each valid for 10 minutes ([02-architecture](plan/02-architecture.md) §4.2):

| Audience | Claims | Accepted by |
| --- | --- | --- |
| `api` | `sub` (user), `tenant_id`, `device_id` | `/v1/*` routes |
| `powersync` | the same | PowerSync only |

`aud` is compared as text: a token for both audiences is refused by both. The public keys are at
`GET /.well-known/jwks.json` (no `/v1`, cached 5 minutes). The settings:

| Variable | Meaning |
| --- | --- |
| `JWT_SIGNING_KEY_PEM` | Secret. PKCS#8 PEM of the RSA key that signs. Newlines may be written as `\n`. |
| `JWT_SIGNING_KID` | `<YYYYMM>-<first 8 hex of the JWK thumbprint>` of that key. |
| `JWT_PUBLIC_KEYS` | JSON array of public JWKs, each with its `kid`: the signing key and, during a rotation, the old one. |
| `JWT_MIN_IAT` | Optional. Tokens issued before this moment are refused (emergency rotation, §8.4). |

Staging and production do not start without the first three. In development the API makes a new key at each start, so
tokens do not survive a restart.

## Sign in by email

`POST /v1/auth/magic-link` with `{ "email": … }` answers `202` the same way for every address. A known address gets a
mail with a link to `WEB_ORIGIN/auth/verify#t=<token>` and a 6-digit code. Both belong to one row of `auth_verifications`
and work once, for 15 minutes; a new request ends the previous row. The answer carries a `nonce`. Native and desktop apps
keep it in memory; the web app gets it as the cookie `__Host-dawwen_nonce` (send `X-Dawwen-Client: web`).

`POST /v1/auth/magic-link/verify` signs in with `{ "token" }` or `{ "email", "code" }`, plus `device` (and `device.id`
from an earlier sign-in). It answers with a `Session`:

- **Link.** Only this POST uses up the row: a GET does nothing, so mail scanners cannot use the link. The landing page
  sends the POST after a tap. On the requesting device it sends the nonce too, and a different nonce is refused; opened
  on another device it works without one, and the address gets a "was this you?" mail.
- **Code.** It counts only with the nonce of its request. 5 wrong codes use up the row, whatever their addresses. After
  10 failures in an hour, or 20 in 24 hours, a code is refused like a wrong one; the 20th locks codes for 24 hours,
  writes `auth.magic_link_verify_failed` and emails the owner. The link keeps working.
- Every refusal is `401 E_UNAUTHENTICATED`. An email that has users in two tenants needs `tenant_id`, otherwise
  `400 E_INVALID_REQUEST` with `fields: ["tenant_id"]`.

Limits: 5 requests an hour per email (the 5th emails the owner and writes `rate_limit.exceeded`), 20 an hour per IP
address, 10 verifications a minute per address; then `429 E_RATE_LIMITED` with `Retry-After`. Failed codes are counted
in the database; the other limits are kept in memory, so a restart resets them.

### Sign-up

`DAWWEN_SIGNUP_MODE` decides what happens to an email without an account. The answer is the same in every mode, so it
never tells whether an address has an account.

| Mode | An unknown email |
| --- | --- |
| `closed` (default, and the only value production accepts) | Gets no mail and no row. The owner's account comes from `pnpm dawwen admin:bootstrap`. |
| `invite` | Gets a link only with `"invite"` from `admin:invite` for that same email, valid 14 days at most. |
| `open` | Gets a link. |

The request may add `"locale"` (`ar` by default) for the language of that mail. The link or code then creates a tenant,
its owner and the owner's settings, in the transaction of the first session; the user's language is the device's. The
row of such a request belongs to the system tenant, and a sign-up stops working at once when the mode is closed again.

## Sessions

A sign-in answers with a `Session`: an access token (10 minutes), the device id and a refresh token. Send the device id
at the next sign-in on the same device, so it keeps its row. The refresh token lives 60 days after its last use and
changes at every `POST /v1/auth/refresh`:

- Native and desktop apps send `{ "refresh_token": "…" }` in the body and keep the new one from the answer.
- The web app sends no body token. Its token is the cookie `__Host-dawwen_rt`, which counts only with `Origin` equal to
  `WEB_ORIGIN` and the header `X-Dawwen-Client: web`; the answer sets the new cookie and has no `refresh_token`.

Two refreshes with one token within 30 seconds both succeed (an app resumed twice). Later, an old token is taken as a
copy: every session of the device ends, the owner gets an email, and the answer is `401 E_SESSION_REVOKED` with
`"wipe": false`. The app then asks for a new sign-in and keeps its local data. `wipe` is `true` only when the owner
revoked the device; only then does the app delete its data. Every route behind `SessionGuard` answers the same as soon
as the device has no live session, not only when its access token expires.

`POST /v1/auth/logout` takes the token the same way and ends the sessions of the device (204). `GET /v1/auth/session`
says whom an access token belongs to.

A refresh token is found before its tenant is known only through the database function `resolve_refresh`, which only
`dawwen_auth` may call (§2.1.1). The other settings of the sign-in module:

| Variable | Meaning |
| --- | --- |
| `AUTH_DATABASE_URL` | Connection of the role `dawwen_auth`, in a pool of its own. |
| `WEB_ORIGIN` | Origin of the web app, for the cookie. |
| `AUTH_HASH_KEY` | Secret. Base64 key of the hashes of emails and IP addresses in `security_events`. |
| `WEBAUTHN_RP_ID` | Optional. The relying-party id of passkeys: the host of `WEB_ORIGIN` (the default) or a domain above it. Production uses `dawwen.toctive.com` (D-014). |

## Browsers

The web app and the desktop app call the API from another origin (`apps/api/src/cors.ts`, 02-architecture §4.1):

| Origin | Allowed | Cookies |
| --- | --- | --- |
| `WEB_ORIGIN` | yes | yes: the refresh cookie |
| `tauri://localhost`, `http://tauri.localhost`, `https://tauri.localhost` (desktop) | yes | no |
| any other | no CORS header, so the browser refuses the answer | — |

Phones send no `Origin` and are not affected.

## Sign-in in the apps

`apps/mobile/src/auth` holds the session of a device for the phone, web and desktop apps:

- `SessionManager` (`session.ts`) signs in with the code or the link, keeps the access token in memory and refreshes it
  10 minutes at a time, one refresh at a time (in a browser also across tabs). Screens use `useSession()` and
  `useSessionManager()`.
- Where the refresh token is kept, per platform (`token-store*.ts`): the Keychain or Keystore through `expo-secure-store` on
  phones (readable after the first unlock, never copied to another device), and nothing on the web, where it is the
  `HttpOnly` cookie of the API; the browser keeps only the ids. The desktop app sends the refresh token in the body, like a
  phone, and keeps it in the keychain of the system (`keychain-store.ts`, see [desktop.md](desktop.md)).
- **The device stays signed in without a network.** A refresh without an answer, a server error or a limit change
  nothing: the app keeps working and tries again when it is back or every 30 seconds. `E_UNAUTHENTICATED` and
  `E_SESSION_REVOKED` with `"wipe": false` show the sign-in page with "your files are saved" and delete nothing. Only
  `"wipe": true` from the server calls `onWipe`, which runs the [remote wipe](#remote-wipe). The device id stays after a
  sign-out, so the device keeps its row.
- Give errors of other routes to `handleError()`: a revoked session there ends it the same way.
- `/sign-in` asks for the email, then the code; `/auth/verify#t=…` is the page of the emailed link. Opening it sends
  nothing; the tap signs in. In a browser the token then leaves the address bar.
- Where the browser has WebAuthn, `/sign-in` also offers "Sign in with a passkey" (`signInWithPasskey()`). `/passkeys`
  lists, adds and removes passkeys through `useAccountApi()`; a `403 E_STEP_UP_REQUIRED` there shows "Confirm it is
  you" with the methods of the answer that this device can use, then repeats the change.

## Probe credential

CI's smoke test, the rollback drill and the latency probe call the API as a synthetic tenant
([06-quality](plan/06-quality.md) §2.7.1), never with a test login or a static key. `pnpm dawwen admin:probe-credential
--tenant <id>` issues the credential of a synthetic tenant, or rotates it, and prints it once: `dwp_` and 43 characters.
Store it only as a secret of the GitHub environment and in Coolify. The database keeps its SHA-256 on a `devices` row with
`scope='probe'`, which it refuses in a tenant that is not synthetic.

- Send it as `Authorization: Bearer dwp_…`. It works only on routes marked `@AllowProbe()`: health and
  `GET /v1/sync/token` now, and capture create, upload and status, and the agent turn when they exist. Any other route answers
  `403 E_FORBIDDEN`.
- It lives 90 days. After a rotation the old one works 24 more hours, then `401 E_UNAUTHENTICATED`.
- Every refusal writes `device.probe_credential_rejected` with the reason and the route. Issue and rotation write their
  own events; uses are counted in the metric `dawwen.auth.probe_uses`.
- The credential is found before its tenant through `resolve_capture_credential`, which only `dawwen_auth` may call.

## Step-up

A security change needs a fresh proof of presence on the device that makes it ([02-architecture](plan/02-architecture.md)
§4.2). A route declares it with `@StepUp(rule, action)`; a command declares `stepUp` in `defineCommand`, and such a
command is never `clientCallable` (it runs online only). The rule is `1`, `2`, or `'adaptive'`: Level 2 once the account
has a passkey or another signed-in `full` device, otherwise Level 1. It can depend on the arguments, as with
`settings.updateSecurity`. Settings fields marked `guarded` are changed only through these commands.

- Without a proof at that level in the last 5 minutes, the answer is `403 E_STEP_UP_REQUIRED` with what to prove:
  `"step_up": { "level": 1, "methods": ["email_code"] }`. The app proves presence and repeats the request.
- **Email code (Level 1, web and desktop only).** `POST /v1/auth/step-up/email` mails a 6-digit code (204), and
  `POST /v1/auth/step-up/email/verify` with `{ "code" }` answers `{ "level": 1, "expires_at": … }`. The code works once,
  for 15 minutes, only on the device that asked; 5 wrong codes use it up. iOS and Android get `403 E_FORBIDDEN`: their
  proof is the device-bound biometric. Level 2 never accepts an email code.
- **Passkey (Level 2, also enough for Level 1).** `POST /v1/auth/step-up/passkey/options` gives a challenge for the
  user's own passkeys (`403 E_FORBIDDEN` without one); `POST /v1/auth/step-up/passkey/verify` with `{ "credential" }`
  answers `{ "level": 2, "expires_at": … }`. A wrong answer is `400 E_INVALID_REQUEST` with `fields: ["credential"]`.
  `methods` lists `passkey` once the account has one, on every platform except the desktop app.
- The device-bound biometric and the push-approve (F4.3) do not exist yet. They will record their proof through
  `StepUpService.recordProof`.
- The rule `'until_passkey'` asks Level 1 while the account has no passkey and Level 2 after; adding a passkey uses it,
  so a stolen mailbox cannot add one to an account that has one.
- After the change succeeds, the account address gets a mail and every other `full` device a push. Neither can be turned
  off. Probe credentials never pass a covered route.
- Events: `auth.step_up_verified` (method, level) and `auth.step_up_failed`.

**New-device tripwire.** A sign-in on a new device, or on a known device that has no live session, pushes "not you? revoke" to the user's other `full` devices and
writes `auth.new_device_sign_in` with the number of devices alerted. The push carries a signed token, valid 7 days:
`POST /v1/auth/new-device/revoke` with `{ "token" }` (no session, no step-up) disables that device and ends its
sessions, so its next request gets `E_SESSION_REVOKED` with `"wipe": true`. A second tap changes nothing. Until the
push channel exists (F4.3) nothing is delivered, and the event says `alert_sent: false`. A sign-in never keeps the
device's earlier step-up proof.

## Passkeys

WebAuthn through `@simplewebauthn/server` (`apps/api/src/auth/passkeys.ts`, D-014). The relying party is
`WEBAUTHN_RP_ID` and the only accepted origin is `WEB_ORIGIN`. Every ceremony starts with an options route that stores a
challenge in `auth_challenges` (its SHA-256, 5 minutes, used once, also when the answer is wrong), and ends with a
verify route that takes the browser's JSON as `credential`. User verification is required. The options of adding a
passkey and of a step-up, and the step-up answer, count 20 an hour per device; over a limit the answer is `429 E_RATE_LIMITED`.

| Route | Needs | Does |
| --- | --- | --- |
| `POST /v1/auth/passkey/register/options` | session, step-up `'until_passkey'` | Options for `navigator.credentials.create()`: a discoverable credential, the user's passkeys excluded. The challenge works only on this device. |
| `POST /v1/auth/passkey/register/verify` | session, step-up `'until_passkey'` | `{ "credential", "name"? }` → the `Passkey`. Writes `auth.passkey_registered` and sends the notice of a covered change. A credential id that exists anywhere: `400` with `fields: ["credential"]`. |
| `POST /v1/auth/passkey/authenticate/options` | nothing (20 a minute per address) | Options for `navigator.credentials.get()` with no `allowCredentials`: the passkey names its account. |
| `POST /v1/auth/passkey/authenticate/verify` | nothing (20 a minute per address) | `{ "credential", "device" }` → a `Session`, like the magic link (`X-Dawwen-Client: web` gets the cookie). `auth.sign_in` has `method: "passkey"`; a new device alerts the others. Every refusal is `401 E_UNAUTHENTICATED`; one for a known passkey also writes `auth.sign_in_failed` (an unknown credential id has no tenant to write it to). Over the limit: `429 E_RATE_LIMITED`. |
| `GET /v1/auth/passkeys` | session | The user's passkeys: id, name, created, last used. |
| `DELETE /v1/auth/passkeys/:id` | session, step-up Level 2 | Removes it (204) and writes `auth.passkey_removed`. Another user's id: `404`. |

The step-up routes of a passkey are [above](#step-up). The sign counter is kept: an answer whose counter does not grow
(a cloned authenticator) is refused, unless the authenticator counts nothing (always 0), as synced passkeys do. A
passkey sign-in never counts as a step-up proof.

Apps: the web app uses the browser's WebAuthn (`apps/mobile/src/auth/passkey.ts`). The desktop app's web view and the
phones offer no passkey yet: phones need a native module and the associated domains of the store accounts
([infra](infra.md#app-association-files)); `passkey.native.ts` is the interface it will fill.

## Mail

`packages/notify` sends mail through a `Mailer`. With `RESEND_API_KEY` set it uses Resend ([D-020](plan/00-decisions.md));
without it, in development, the API prints each mail in its terminal; tests use `createMemoryMailer()` and read `sent`.
Staging and production refuse to start without the key. The sending domain is set up in SPIKE-14 (`T0.4-15`).

## Call the API

```ts
const api = createApiClient({ baseUrl, accessToken });
const health = await answerOf(api.GET('/healthz'));
```

Paths, bodies and answers are typed. `answerOf()` returns the data or throws a `RequestError`; show
`errorText(i18n, error.code)`. The code is `E_UNAVAILABLE` when the API did not answer: without a connection there is no
`status`; behind the sign-in page of a public network there is one. A request that the app stops with its signal throws an
error with the name `AbortError`. A route without an answer returns status 204.

## Device language

`PATCH /v1/devices/current` with `{ "locale": "ar" | "en" }` sets `devices.locale` of the signed-in device and answers
`204`. The server writes mails and pushes to that device in this language; it overrides `user_settings.locale`, the
default that every device of the user follows ([E0](plan/features/E0-foundations.md) T0.3-04). The app calls it when the
user changes the language, next to the synced `settings.update`.

- It needs an access token. The device is the one of the token; the body names no id, so a device can change no other.
- It runs the command `devices.setLocale` (`packages/core/src/settings/device-locale.ts`, not for uploads) and writes its
  history like every change. The same language again changes nothing.
- An unknown language or any other field is `400`.

## Devices

The devices screen (Settings → Account & devices, F0.4, T0.4-09) uses two routes of `apps/api/src/devices`; the rules
live in `SessionService` next to the new-device revoke.

| Route | Needs | Does |
| --- | --- | --- |
| `GET /v1/devices` | session | `{ "devices": [...] }`: the user's `full` devices with a live session, those signed out (expired, reused or logged-out refresh token) for 180 days after they were last seen (`SIGNED_OUT_LIST_DAYS`: they may still hold local data, and a stolen phone kept offline past its 60-day refresh token must stay revocable), and capture credentials that have not expired, most recently seen first. Each has `platform`, `form_factor`, `app_version`, `scope`, `capture_kind`, `last_seen_at`, `created_at`, `restricted_until` (only while it lasts), `signed_in` and `is_current` for the device that asks. Revoked and probe devices are not listed. |
| `DELETE /v1/devices/:id` | session | The owner revoke (AC 6): sets `disabled_at`, turns its push off, drops a capture credential's hashes, ends its sessions and writes `device.revoked` (or `device.capture_credential_revoked`) with `via: "devices_screen"` and the revoking device. `204`; a second revoke changes nothing. The device that asks: `400` with `fields: ["id"]` (it signs out instead). Another user's or an unknown id: `404`. |

The revoked device learns it at its next request, not when its access token expires: every route with a session, the
refresh and `GET /v1/sync/token` answer `401 E_SESSION_REVOKED` with `"wipe": true`, so PowerSync gets no new token and
closes the stream when the current one expires (≤ 10 minutes, SPIKE-02). A revoked device that signs in again gets a new
row. A signed-out device that comes back with its old refresh token, even an expired one, also gets `"wipe": true`: the
refresh reads `disabled_at` first. Only an owner revoke (this route or the one-tap revoke of the new-device alert) sets
`disabled_at`; a reused refresh token never does (`wipe: false`, AC 2). The revoke locks the device's sessions before the
device, in the order of a refresh, so the two cannot deadlock.

### Remote wipe

`SessionManager` calls `onWipe` only when a `401 E_SESSION_REVOKED` carries `"wipe": true` (AC 11: nothing on the device
sets it). The app (`apps/mobile/src/auth/erase-local.ts`) then runs every registered eraser before it shows the sign-in
page with "This device was removed from your account". Several refused requests at once erase once, and the session ends
even when an eraser fails. No request waits for the wipe: the erasers close the sync stream, which may itself be waiting
for that request (its token or an upload). Until the session has ended, `accessToken()` refuses, and `settled()` waits
for the end:

- the sync (`SyncSlot.erase`): empties the open database, closes it and deletes the user's database file; on a phone
  also its SQLCipher key, the databases in quarantine and the lost-edits note;
- the capture files: every audio file, recording in progress and sidecar (`capture/erase.ts`);
- the language change that waited for upload (`sync/unsent-locale`).

An eraser that fails, or takes more than 15 seconds (`ERASER_TIMEOUT_MS`), does not stop the others and is logged; the
sign-out and the notice follow anyway. A feature that keeps more on the device (drafts, the widget snapshot, a
paired watch's or share extension's capture credential) registers its own eraser with `registerEraser()` when it lands.
Pending uploads are not offered for export on a wipe: the revoker may be the owner reporting a theft.

## AI models

The settings screen "AI models" ([E0](plan/features/E0-foundations.md) F0.9, [03-ai](plan/03-ai.md) §1.7) reads and
changes which models run each AI task, and tries a model before choosing it. All five routes need an access token of the **owner**: a member gets `403
E_FORBIDDEN`. The configuration is server-side and not synced, so the screen needs a connection. No agent tool reaches
these routes (03-ai §7.1 tier T4).

- `GET /v1/ai/models` lists the model catalog (`ai_model_catalog`) for the picker: capabilities, price, context length,
  `has_batch`, `has_zdr`, reasoning levels and announced end. Models that have ended or that OpenRouter no longer lists
  are left out. `?requires=structured,tools` keeps models with every one of those capabilities (an unknown one is
  `400`). `?task=extract.items` keeps the models that task can use and adds `eval_score`, the last eval result of the
  model for the task, or `null` for "not evaluated".
- `GET /v1/ai/config` returns every task key with its defaults, what the tenant changed, the effective chain and, for
  the primary, the fallbacks, the budget fallback and the params, the `layer` that set it (`default`, `env` or
  `tenant`, 03-ai §1.3). Each model has a `problem` when the task cannot use it now (`model_gone`,
  `missing_capability`, …), which the screen shows as a warning; `resolved` is what a call runs with.
- `PUT /v1/ai/config` with `{ task_key, primary?, fallbacks?, budget_fallback?, params?, confirm_unevaluated? }`
  replaces the tenant's layer for that task and answers with the task as `GET` shows it. A missing or `null` field
  takes the default again, so `{ "task_key": "extract.items" }` is "Reset to default". It refuses:
  - a model that is not in the catalog, has ended, or is a direct speech provider without a key: `422
    E_MODEL_UNAVAILABLE`;
  - a model that lacks a capability of the task, or a speech model for a text task: `422 E_MODEL_CAPABILITY` (F0.9 AC
    2);
  - a model repeated in the chain, or `params.max_tokens` above the task's limit: `400 E_INVALID_REQUEST`;
  - a model without an eval result for the task, unless `confirm_unevaluated` is `true`: `409 E_MODEL_UNEVALUATED`
    (F0.9 AC 3).

  `fields` names the parts, such as `primary` or `fallbacks.1`. The change runs the server-only command
  `ai.setTaskConfig` (`packages/core/src/settings/ai-config.ts`) and is written to the history with source `ui`; the
  history keeps the task and the confirmed unevaluated models in `source_ref`.
- `GET /v1/ai/samples?task=text.cleanup` lists the stored synthetic samples of "Try this model" (`id`, `text`,
  `source`): made-up notes of a made-up owner in `packages/pipeline/src/try/samples.ts`, never data of the tenant. A
  task whose prompt does not exist yet has none (today only `text.cleanup` and `route.workspace` have samples).
- `POST /v1/ai/try` with `{ task_key, model, sample_id }` runs the sample twice: with the tenant's current main model
  (and its params) and with `model`, each pinned by a per-request override (03-ai §1.3 layer 4,
  `override_source='settings_try'`), one model per request and no fallbacks. The same model on both sides runs once. The
  answer has `current` and `tried`, each with `model`, `status` (`done`/`failed`), `text` (one line: the clean text, or
  the workspace, project and reason), `output`, `error_code` (such as `E_AI_BAD_ANSWER`), `cost_usd`, `cost_source`,
  `latency_ms` and the token counts. `cost_usd`, the tokens and `requests` cover every request of the run, a repair or a
  retry included, also when it failed; `list_cost_usd` prices the same tokens at the catalog's list price without the
  cached-input discount, and the screen compares the two models on it. Each model has its own prompt-cache session. A
  model that fails is a run with its `error_code`, not a refusal. Each request is a
  row of `ai_usage`, and its cost counts toward the month's budget. It refuses an unknown sample (`400
  E_INVALID_REQUEST`), a model that the catalog does not have or that cannot do the task (`422 E_MODEL_UNAVAILABLE`,
  `E_MODEL_CAPABILITY`; an unevaluated model is fine), a try at the month's cap (`409 E_BUDGET_CAPPED`), and answers
  `503 E_UNAVAILABLE` while the API has neither `OPENROUTER_API_KEY` nor `AI_FAKE=1`. With `AI_FAKE=1` the provider
  gives each sample's recorded answer, the cost is estimated from the catalog's prices, and nothing is written to
  `ai_usage`.

## Search

`GET /v1/search?q=…` finds the items of the signed-in tenant by keywords, in Arabic, English or Franco
([E3](plan/features/E3-agent.md) F3.5 Behavior 3, T3.5-01). Offline, the apps search their `local_search` table instead
(T3.5-20), with the same keys.

- **Index.** `items.search_norm` holds three keys of every word of the title, the body, the names of the item's live tags
  and of its live people: the folded word (weight A), its light stem (B) and its sound keys (C), from `searchKeys` of
  `packages/core` ([SPIKE-08](spikes/SPIKE-08.md)). The Repo writes it after every write of `items`, `item_tags`,
  `item_people`, `tags` or `people` that changes those texts (`refreshItemSearch` in `packages/db/src/search.ts`); no
  command may write it. `items.title_norm` (`normalizeArabic` of the title) carries the trigrams.
- **Stages.** First the items with **all** words, each by any of its keys; then those whose title has all words
  **near**ly (`pg_trgm` `word_similarity` ≥ 0.6) and, for a search of several words, at least one word by a key; then
  those with **any** word. A later
  stage runs only while the page has room (`limit`, default 20, at most 50). In the `all` and `any` stages
  `ts_rank` orders the items, a folded word counting more than a stem and a stem more than a sound key; in the `near`
  stage the sum of the words' `word_similarity` to the title does. Each hit says its `stage`. Words that
  SPIKE-08 leaves out (في، من، على، مع، عن, `el`, `al`, `il`) are not searched; a search of only those finds nothing.
- **Time limit.** The first stage always runs. The later ones stop 200 ms after the search began (`SEARCH_BUDGET_MS`):
  none starts after it, and Postgres cancels a running one (`statement_timeout` in a savepoint). The answer then has
  `"complete": false` and keeps what was found.
- **Filters.** `workspace_id`, `type` and `status` (comma lists), `person_id`, `tag_id`, and `from`/`to` (moments with
  an offset, on `created_at`; `to` is excluded). Deleted items are never found.
- **Answer.** Hits grouped by workspace, the workspaces in the order of their best hit. A hit has the title with
  `title_highlights`, and a `snippet` of the body around its first hit with `snippet_highlights`: `[start, end)` ranges
  in UTF-16 code units of the text as it was written, harakat and tatweel included.

```json
{
  "groups": [
    {
      "workspace_id": "0190…",
      "hits": [
        {
          "entity_type": "item",
          "id": "0190…",
          "type": "task",
          "status": "inbox",
          "title": "أدفع فاتورة الكهرباء",
          "title_highlights": [[5, 11], [12, 20]],
          "snippet": null,
          "snippet_highlights": [],
          "stage": "all",
          "created_at": "2026-12-20T09:00:00.000Z"
        }
      ]
    }
  ],
  "complete": true
}
```

A search never crosses tenants: it runs under row-level security in the tenant of the session, and the cross-tenant route
suite attacks it with the victim's words and workspace. A request without a session is `401`; an empty or too long `q`
(over 200 characters or 32 words), an unknown type or status, a bad id or moment, or an unknown field is `400`.

**Speed.** On the 300 searches of SPIKE-08 among 20,000 other notes with titles and bodies
(`search.integration.test.ts`), 86 % find their note in the first ten when every stage may run (the bar is 85 %), and
the same searches over HTTP with the 200 ms limit take p50 103 ms and p95 131 ms on a workstation; the test fails above
p95 300 ms, the target of F3.5. Under row-level security Postgres does not use the GIN indexes of
`search_norm` and `title_norm` for `@@` and `<%`, which are not leakproof: every search reads the tenant's items. With
several words the near stage therefore tests the cheap `@@` before the trigrams, so a search whose every word is
misspelled beyond its keys is not found.

**Size.** A very long body is indexed in part: the first 100,000 characters of all texts together and at most 10,000
words, keys of at most 100 characters, and at most half of the 1 MB that Postgres allows a `tsvector`. An item is never
refused for its index. A hit's snippet looks for its first hit in the first 10,000 characters of the body only, so a hit
costs bounded time whatever the body.

**Writers.** The index follows the texts only through the Repo. A write of item text, tags or people that bypasses it,
such as the erasure of a person (D-053), must go through the Repo or call `refreshItemSearch`, so that erased names
leave `search_norm`.

**After the commit.** In a command's transaction the Repo only marks the items whose text, tags or people changed, in
the server-only table `search_dirty`. Once the transaction commits, and before the request returns, each marked item
is rewritten in its own short transaction: lock the item, read its committed texts, write `search_norm`, drop its
marks. So a search may miss a write for a few milliseconds after it commits, and the index never takes a lock against
the order tag, then item, then link that the commands keep.

A request rewrites at most 50 items of its own commit (`MAX_REFRESH`), so a rename of a tag or person on many items
does not hold the request for one transaction per item. Every commit in the tenant also rewrites the 10 oldest marks
left before it (`SWEEP`). The other items keep their mark, as does a rewrite that fails or a process that stops
before it; until their rewrite a search finds them by their words before the write.

**How stale it can be.** An edit of up to 50 items is found by its new words once the request returns. Marks that no
commit took on are rewritten by the worker job `search.dirty_sweep`, scheduled every minute, one run at a time. A run
rewrites up to 6,000 items, the oldest marks of each tenant first, shared evenly among the tenants with marks: at
least 50 and at most 500 per tenant, and a share one tenant does not need goes to the others. It stops between items
after 240 seconds. The tenants it served longest ago go first, so with more tenants than one run has room for, each
gets its turn within a few runs.

So, even with no further request, a mark with k marks before it in its tenant is rewritten within about 1 + ⌈k / s⌉
runs, where s = min(500, 6,000 / n) and n is the number of tenants with marks. Runs follow each other every minute,
or as soon as the last one ends if it took longer, at most 240 seconds. With rewrites of 10 ms or less a run of 6,000
takes a minute: one tenant that renames a tag on 5,000 items then has them all found by the new name within about 11
minutes, and 20 tenants doing so at once within about 18 minutes. Later commits in the tenant only shorten this. An
item that a long transaction holds is tried again on the next run. The alert `SearchIndexBehind` fires when a mark is
older than 30 minutes for 10 minutes.

## Sync token

`GET /v1/sync/token` gives a device the token that opens its PowerSync stream ([02-architecture](plan/02-architecture.md)
§3.3, §4.2). The device sends it to PowerSync as `Authorization: Token …`, never to the API.

```json
{ "token": "eyJhbGciOiJSUzI1NiIs…", "expires_at": "2026-12-24T09:10:00.000Z" }
```

- It needs an access token and the header `X-Dawwen-Build`, like the upload, checked in the same order: no live session
  is `401` (a revoked device gets no stream), then a build below `MIN_CLIENT_BUILD_*` is `426 E_CLIENT_TOO_OLD`. The
  probe credential works here, for the smoke test after a deploy.
- The token is an RS256 JWT of the same keys as the access token, served by the same JWKS, with `aud=powersync`, `sub`
  (the user), `tenant_id`, `device_id`, `iat` and `exp` (10 minutes) and nothing else. Every API route refuses it, and
  PowerSync refuses access tokens (`aud=api`).
- The answer has `Cache-Control: no-store`. The app asks again shortly before `expires_at`; PowerSync closes the stream
  when its token expires.

## Sync upload

`POST /v1/sync/upload` takes the commands that a device ran offline and runs them again on the server
([02-architecture](plan/02-architecture.md) §3.4). The code is `applyUpload()` in `packages/sync/src/server/apply.ts`; the
schemas are `uploadRequestSchema` and `uploadResponseSchema` in `packages/core`.

```json
{
  "sent_at": "2026-12-23T09:30:00.000Z",
  "commands": [
    {
      "id": "0193f1c2-…",
      "name": "settings.update",
      "v": 1,
      "args": { "group": "general", "patch": { "numerals": "arab" } },
      "client_seq": 12,
      "issued_at": "2026-12-23T09:00:00.000Z",
      "device_id": "0193f1a0-…",
      "build_id": "ios-42"
    }
  ]
}
```

- It needs an access token (`Authorization: Bearer …`, see [Sessions](#sessions)) and the header `X-Dawwen-Build`. The token
  is checked first, so a request without a live session gets `401` and learns nothing about builds; a revoked device gets
  `401 E_SESSION_REVOKED` like on every other route. Then a build below `MIN_CLIENT_BUILD_*` gets `426 E_CLIENT_TOO_OLD`
  before any command runs. The probe credential is refused here (`403`).
- At most 50 commands, in `client_seq` order. The tenant, the user and the device come from the token
  (`@CurrentDevice()`); `device_id` in the body is not used. Moments (`sent_at`, `issued_at`) must fall in the years
  0001 to 9999 in UTC; anything else is a `400` for the whole request.
- `args` may nest objects and arrays at most 32 levels deep (`MAX_ARGS_DEPTH` of `packages/core`). A deeper command is
  `rejected` with `E_INVALID_ARGS`, alone: the other commands of the batch still run.
- The answer is `200` with one outcome per command, in order, also when commands are refused:
  `{ id, status, error_code, root_command_id, root_error_code, id_remap }`. `status` is `applied`, `reconciled` (the server
  kept its own row and `id_remap` names it) or `rejected` with an error code. `E_DEPENDENCY_REJECTED` names the first
  refused command of the chain in `root_command_id` and its code in `root_error_code`.
- Sending the same batch again is safe: every command id gets its stored outcome. A 5xx means nothing of the batch was
  kept; send it again.
