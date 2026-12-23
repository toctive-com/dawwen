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

## Call the API

```ts
const api = createApiClient({ baseUrl, accessToken });
const health = await answerOf(api.GET('/healthz'));
```

Paths, bodies and answers are typed. `answerOf()` returns the data or throws a `RequestError`; show
`errorText(i18n, error.code)`. The code is `E_UNAVAILABLE` when the API did not answer: without a connection there is no
`status`; behind the sign-in page of a public network there is one. A request that the app stops with its signal throws an
error with the name `AbortError`. A route without an answer returns status 204.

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

- It needs a signed-in device and the header `X-Dawwen-Build`. A build below `MIN_CLIENT_BUILD_*` gets `426 E_CLIENT_TOO_OLD`
  before any command runs. Until sign-in exists (T0.4-04), `createApp()` gets a `SessionResolver` and the server has none,
  so the route answers 401.
- At most 50 commands, in `client_seq` order. The user and the device come from the session; `device_id` in the body is
  not used.
- The answer is `200` with one outcome per command, in order, also when commands are refused:
  `{ id, status, error_code, root_command_id, root_error_code, id_remap }`. `status` is `applied`, `reconciled` (the server
  kept its own row and `id_remap` names it) or `rejected` with an error code. `E_DEPENDENCY_REJECTED` names the first
  refused command of the chain in `root_command_id` and its code in `root_error_code`.
- Sending the same batch again is safe: every command id gets its stored outcome. A 5xx means nothing of the batch was
  kept; send it again.
