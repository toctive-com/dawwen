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
| `dawwen.ai.call.duration` (s)                             | `task_key`, `model_id`, `outcome` | `measure.aiCall()`, each request to a model; not one that was stopped |
| `dawwen.ai.hedges`                                        | `task_key`, `code` (`sent`, `won`, `capped`) | `measure.aiHedge()`, second requests (03-ai §2.1 rule 3) |
| `dawwen.speech.audio` (s)                                 | `provider`, `model_id`      | `measure.speech()`                                  |
| `dawwen.sync.rejections`                                  | `code`                      | `measure.syncRejection()`                           |
| `dawwen.agent.entity_args`                                | `code` (`resolved`, `malformed_id`, `hallucinated_ref`) | `measure.agentEntityArgs()`, each agent tool call with entity arguments (E3 F3.2 Behavior 3a); the malformed-id rate is the refused ÷ all |
| `dawwen.search.dirty_backlog`, `.dirty_oldest` (s)        | none                        | `measure.searchBacklog()`, at the start and end of each `search.dirty_sweep`; for 5 min |
| `dawwen.ai.default_models_missing` (gauge)                | `model_id`, `code`          | `measure.defaultModelsMissing()`, after each catalog check: 1 while gone, 0 once back |
| `dawwen.client.upload_queue`, `.upload_oldest` (s)        | none                        | `measure.uploadQueue()`, for each report of a device |

- Rates and errors come from the count of a duration: there is no separate counter.
- Every worker reports the same queues, so use the maximum and not the sum. A queue that cannot be read has no value.
- Devices are a histogram of their reports and not a gauge, because one device would overwrite another.
- A label has few values. Ids belong in logs and spans. The list is `LABELS` in `src/metrics.ts`.

## Dashboards that read Postgres

Month-scale numbers (AI cost, queues) come from Postgres, not from Prometheus ([06-quality](plan/06-quality.md) §8.1).
Grafana signs in as `dawwen_reporting`, which may read only the views of the schema `reporting` and gets
`permission denied` on every table. The views add up rows of every tenant and return ids, enums and numbers, never
text that a user wrote. They belong to `dawwen_reporting_owner`, which nobody signs in as and which bypasses row-level
security; they are `security_barrier`.

| View | One row per | Columns |
| --- | --- | --- |
| `reporting.ai_usage_daily` | tenant, Cairo day, task and model | `synthetic`, `calls`, `failed`, `cancelled`, `fallbacks` (not counting second requests), `hedged`, the tokens, `audio_seconds`, `cost_usd` and `cost_unknown`, `latency_p50_ms`, `latency_p95_ms` |
| `reporting.ai_budgets_current` | tenant and scope, this Cairo month | `synthetic`, `scope`, `period_start`, `cap_usd`, `spent_usd`, `state`, `spent_ratio`, today's `escalations_today`, `escalation_cap`, `updated_at` |
| `reporting.queue_stats` | pg-boss queue | the counts that pg-boss keeps (`queued_count`, `active_count`, `failed_count`, …), `ready_oldest_seconds`, `paused`, `counted_at` |

`pipeline_stage_stats` follows with the stage history of captures. The connection of the data source counts 2 in the budget of 02 §8.1.1 (T0.8-04).

**Add a view.** Write its query in `REPORTING_VIEWS` of `packages/db/src/reporting.ts`, give `dawwen_reporting_owner`
`SELECT` on the tables it reads (`TABLE_ACCESS` in `access.ts`, or the grants in `createReports()` outside `public`), and
add its text columns to the list in `reporting.integration.test.ts`: only names that the code gives may be text.
`pnpm db:migrate` makes it; `pnpm db:lint` fails on a view that is not in the list, not `security_barrier`, owned by
another role or readable by more than `dawwen_reporting`, and on any right of `dawwen_reporting` outside the schema.
The views are not in a migration on purpose: a view stops Drizzle and pg-boss from changing the columns it reads, so
`migrate()` removes them before the migrations and makes them again afterwards.

## Alerts

The rules are in `infra/alerts/`: metric alerts in the Prometheus format (`*.rules.yaml`) and the security alert class
(`security.yaml`), which the worker checks against `security_events` every minute and sends to the owner. What each
alert means, its runbook, delivery and the settings of the worker: [ops/observability.md](ops/observability.md).

- A new metric that should alert: add a rule with a `runbook_url` to a section of `docs/ops/alerts.md`, and a case that
  fires and one that stays silent to `infra/alerts/tests/metrics.yaml`. `pnpm test:alerts` runs them in promtool.
- A new security event kind that should alert: add it to a row of `security.yaml` (a kind in one row only). The replay
  test covers every kind of every row by itself; add a fixture stream when the row is new.

## Settings

| Variable        | Meaning                                                                     |
| --------------- | --------------------------------------------------------------------------- |
| `LOG_LEVEL`     | `debug`, `info` (default), `warn`, `error`, `silent`                        |
| `ENVIRONMENT`   | `development` (default), `staging`, `production`; a label on traces and metrics |
| `OTLP_ENDPOINT` | Address of the OpenTelemetry collector. Empty: spans only connect log lines, and nothing is measured |
