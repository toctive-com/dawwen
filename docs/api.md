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
| `AUTH_DATABASE_URL` | Connection of the role `dawwen_auth`. |
| `WEB_ORIGIN` | Origin of the web app, for the cookie. |
| `AUTH_HASH_KEY` | Secret. Base64 key of the hashes of emails and IP addresses in `security_events`. |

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
