# Logs, traces and metrics

Package: `packages/observability`. The API and the worker use it; no other code writes to the console.
The rule from [06-quality](plan/06-quality.md) §8.5: logs, traces and metrics never contain what a user said,
wrote or received. They contain ids, names from the code, and numbers.

## Writing a log line

```ts
log.info('Stage done', { stage: 'transcribe', duration_ms: 840 });
log.error('Stage failed', { stage: 'transcribe', error });
```

- The message is fixed text. A variable or a template in the message does not compile.
- The fields are the list `FIELDS` in `packages/observability/src/fields.ts`. Anything else is dropped. A value that
  does not look like an id, a code or a route becomes `[removed]`.
- Pass an error as `error`. Its type, code, constraint, place and cause are logged, never its message.
- `log.external()` is only for messages that a library wrote. Arabic text, emails, tokens and long numbers are masked,
  but words in Latin letters are not recognised.
- Every line has `trace_id`, `span_id` and the fields of the request or job around it. Do not repeat them.

- A number of ten digits or more is removed too: it could be a phone number.
- `logCrashes(log)` in `main.ts` logs an error that nothing caught, without its message, and ends the process. The
  container then starts again.

Add a field to `FIELDS` only when its value can never be something a user said, wrote or received.

## Testing it

`PRIVATE_TEXTS` in `packages/testing` has made-up Arabic, Franco and English notes, phone numbers, a national id and an
email address. Send them through new code and expect `findPrivateTexts(output)` to be empty, as
`apps/api/src/private-texts.test.ts` does for every part of a request.

## Spans

| Span                          | Made by              | Fields                                                                  |
| ----------------------------- | -------------------- | ----------------------------------------------------------------------- |
| `GET /v1/items/:id` (request) | `observeRequests()`  | `request_id`, `method`, `route`, `status`, `duration_ms`                |
| `job capture.process` (job)   | `withJobSpan()`      | `queue`, `job_id`, `tenant_id`, `capture_id`, `attempt`                 |
| `call openrouter` (provider)  | `withProviderSpan()` | `provider`, `task_key`, `model_id`, `attempt`, `fallback_depth`, tokens |
| `stage stt` (pipeline)        | `withStageSpan()`    | `stage`, and what helps to find it                                      |
| other work                    | `withSpan()`         | what helps to find it, from `FIELDS`                                    |

- Attributes have the same names as log fields, so one search finds both.
- The span name is fixed text or a route pattern. Ids go in the fields.
- A failed span has the status "error" and the field `code`. Events and messages are removed before spans are sent.

## One trace from the request to the provider

Queue a job with `boss.send(queue, withTraceparent(data))` and run it inside `withJobSpan(queue, job, work)`. The
job's data gets one extra key, `traceparent`. Ids in job data are named `tenant_id` and `capture_id`. A worker
that fetches several jobs at once calls `withJobSpan` for each of them.

The API starts a new trace for each request and ignores a `traceparent` from outside. It keeps a client's
`x-request-id` (8–64 letters, digits, `-`, `_`) or makes one, and sends it back, so an error on a device can be found.
A client that leaves before the answer is logged with status 499.

## Metrics

| Metric                                                    | Labels                      | Measured by                                         |
| --------------------------------------------------------- | --------------------------- | --------------------------------------------------- |
| `http.server.request.duration` (s)                        | `method`, `route`, `status` | `observeRequests()`                                 |
| `dawwen.job.duration` (s)                                 | `queue`, `outcome`          | `withJobSpan()`, for each attempt                   |
| `dawwen.queue.ready`, `.active`, `.oldest` (s)            | `queue`                     | the worker, every 30 seconds                        |
| `dawwen.stage.duration` (s)                               | `stage`, `outcome`          | `withStageSpan()`                                   |
| `dawwen.capture.duration` (s)                             | `outcome`                   | `measure.capture()`, from the recording to its items |
| `dawwen.speech.audio` (s)                                 | `provider`, `model_id`      | `measure.speech()`                                  |
| `dawwen.sync.rejections`                                  | `code`                      | `measure.syncRejection()`                           |
| `dawwen.client.upload_queue`, `.upload_oldest` (s)        | none                        | `measure.uploadQueue()`, for each report of a device |

- Rates and errors come from the count of a duration: there is no separate counter.
- Every worker reports the same queues, so use the maximum and not the sum. A queue that cannot be read has no value.
- Devices are a histogram of their reports and not a gauge, because one device would overwrite another.
- A label has few values. Ids belong in logs and spans. The list is `LABELS` in `src/metrics.ts`.

## Settings

| Variable        | Meaning                                                                     |
| --------------- | --------------------------------------------------------------------------- |
| `LOG_LEVEL`     | `debug`, `info` (default), `warn`, `error`, `silent`                        |
| `ENVIRONMENT`   | `development` (default), `staging`, `production`; a label on traces and metrics |
| `OTLP_ENDPOINT` | Address of the OpenTelemetry collector. Empty: spans only connect log lines, and nothing is measured |
