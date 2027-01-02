# Observability for the operator

What watches Dawwen in production and staging, what each alert means, and where its runbook is. How the code writes
logs, traces and metrics is in [docs/observability.md](../observability.md); the design is F0.8 and
[06-quality §8](../plan/06-quality.md).

**State (2026-12-24).** The alert rules, the security alert rule in the worker and their tests are in the repository
(T0.8-05, T0.8-20). The telemetry stack that evaluates the metric rules (Grafana, Prometheus, Loki, Tempo behind
`otel-collector`, T0.8-04), GlitchTip (T0.8-16) and the external uptime checker (T0.8-10) are **not deployed yet**:
until they are, the metric alerts below exist only as files, and only the security alerts reach the owner. Sections
marked *planned* describe what those tasks set up.

## Where the signals go

| Signal | Path | Kept |
| --- | --- | --- |
| Logs | pino JSON on stdout → collector → Loki, label `env` | 7 days |
| Traces | OTLP → collector → Tempo (all errors and slow captures, 20 % of the rest) | 3 days |
| Metrics | OTLP from `api`/`worker`, node, Postgres and blackbox exporters → Prometheus | 7 days |
| AI cost and month-scale trends | Postgres views of the schema `reporting`, read by Grafana as `dawwen_reporting` | as the data |
| Client and server errors | GlitchTip, Sentry SDKs | 30 days |
| Security events | `security_events` in Postgres, read every minute by the worker | 1 year |

Staging sends to the same stack with `env="staging"`. The stack never blocks the product: the collector buffers, then
drops.

## Dashboards (planned, T0.8-04)

Grafana is reachable only through the authenticated Coolify route or an SSH tunnel, owner only (06-quality §8.1).

| Dashboard | Look here for |
| --- | --- |
| Capture pipeline | captures by state, stage latency p50/p95 against the 25 s NFR, failures and `needs_review` by stage and model, dead letters, STT seconds per day, upload queues reported by devices |
| API | rate, errors and duration per route, SSE connections, 4xx/5xx by tenant id |
| Sync | upload rejections, conflicts, initial-sync duration, replication lag, PowerSync health |
| Queues | ready jobs and oldest-job age per pg-boss queue, retries, missed schedules |
| AI cost | month to date against the cap, cost per task, model and Cairo day, the separate **ops** line against its $10 cap |
| AI quality | eval composites, canaries and drift monitors (03-ai §6.5); agent tool calls refused for their entity arguments, `malformed_id` and `hallucinated_ref` ÷ all calls with entity arguments (`dawwen.agent.entity_args`, E3 F3.2 Behavior 3a) |
| Infra | CPU, memory and disk per container, Postgres connections and WAL archiving, backup age, certificate expiry |
| Product health | daily captures, plan accept/edit ratio, nudges, undo rate |

## GlitchTip projects (planned, T0.8-16)

GlitchTip runs as its own Coolify resource on `errors.dawwen.toctive.com`. Only the ingest paths are public; the UI and
API are behind the authenticated route, with sign-up off and TOTP for the owner (06-quality §8.1).

| Project | Reports from | Since |
| --- | --- | --- |
| `api-production`, `api-staging` | `apps/api` | M0 |
| `worker-production`, `worker-staging` | `apps/worker` | M0 |
| `web-production`, `web-staging` | the web export of `apps/mobile`, source maps uploaded in CI | M0 |
| `desktop-production` | `apps/desktop` | M1 (T0.8-06) |
| `ios-production`, `android-production` | `apps/mobile`, dSYMs and maps uploaded in CI | M1 (T0.8-06) |

Every project uses the same scrubbing as the logs (`beforeSend`): ids and codes only.

## Alerts

Two kinds of rules, both in `infra/alerts/`:

- **Metric alerts**, `*.rules.yaml`, in the Prometheus rule format. Prometheus evaluates them once the stack runs
  (T0.8-04). Each has the labels `severity` (`info`, `warning`, `critical`) and `area`, and the annotations `summary`,
  `producer` (what exports the metric) and `runbook_url`.
- **Security alerts**, `security.yaml`, read by the worker every minute (below).

All of them go to the owner by email (Resend, D-020) and push (F4.3, once it exists), deduped and rate-limited. Every
alert links to a section of [alerts.md](alerts.md) or [security-alerts.md](security-alerts.md).

### Metric alerts

| Alert | Fires when | Severity | Metric from | Runbook |
| --- | --- | --- | --- | --- |
| `DeadLetterJob` | a job lands in `dead_letters` | warning | worker | [alerts.md#deadletterjob](alerts.md#deadletterjob) |
| `HighErrorRate` | > 2 % of API requests are 5xx over 10 min | critical | api | [alerts.md#higherrorrate](alerts.md#higherrorrate) |
| `PipelineSlow` | capture p95 > 25 s over 1 h | warning | worker | [alerts.md#pipelineslow](alerts.md#pipelineslow) |
| `WindowSweepLate` | `sync.window_sweep` not done for 26 h | warning | worker | [alerts.md#windowsweeplate](alerts.md#windowsweeplate) |
| `DefaultModelMissing` | the last catalog check found a default model gone or unfit | warning | worker | [alerts.md#defaultmodelmissing](alerts.md#defaultmodelmissing) |
| `CatalogSyncLate` | `ai.catalog.sync` not done for 26 h | warning | worker | [alerts.md#catalogsynclate](alerts.md#catalogsynclate) |
| `SearchIndexBehind` | the oldest `search_dirty` mark older than 30 min, for 10 min | warning | worker, `search.dirty_sweep` | [alerts.md#searchindexbehind](alerts.md#searchindexbehind) |
| `DiskAlmostFull` | a disk > 80 % for 10 min | warning | node_exporter | [alerts.md#diskalmostfull](alerts.md#diskalmostfull) |
| `HostMemoryLow` | < 10 % of memory available for 5 min | critical | node_exporter | [alerts.md#hostmemorylow](alerts.md#hostmemorylow) |
| `HostMemoryHeadroom` | < 1.5 GiB available for 15 min | warning | node_exporter | [alerts.md#hostmemoryheadroom](alerts.md#hostmemoryheadroom) |
| `HostSwapIn` | swap-in for 15 min | warning | node_exporter | [alerts.md#hostmemoryheadroom](alerts.md#hostmemoryheadroom) |
| `ContainerOomKilled` | any OOM kill | critical | node_exporter | [alerts.md#containeroomkilled](alerts.md#containeroomkilled) |
| `CertificateExpiring` | a certificate expires within 14 days | warning | blackbox_exporter | [alerts.md#certificateexpiring](alerts.md#certificateexpiring) |
| `PostgresRestarted` | Postgres started again | critical | postgres_exporter | [alerts.md#postgresrestarted](alerts.md#postgresrestarted) |
| `PostgresConnectionsHigh` | > 70 % of `max_connections` for 15 min | warning | postgres_exporter | [alerts.md#postgresconnectionshigh](alerts.md#postgresconnectionshigh) |
| `PowerSyncSlotWalRetained` | the slot holds > 2 GiB of WAL | warning | postgres_exporter | [alerts.md#powersyncslot](alerts.md#powersyncslot) |
| `PowerSyncSlotInactive` | the slot inactive for 30 min | warning | postgres_exporter | [alerts.md#powersyncslot](alerts.md#powersyncslot) |
| `PowerSyncSlotWalLost` | `wal_status` unreserved or lost | critical | postgres_exporter | [alerts.md#powersyncslot](alerts.md#powersyncslot) |
| `WalArchiveFailing` | `pg_stat_archiver.failed_count` rose | critical | postgres_exporter | [alerts.md#walarchive](alerts.md#walarchive) |
| `WalArchiveLag` | nothing archived for 15 min | critical | postgres_exporter | [alerts.md#walarchive](alerts.md#walarchive) |
| `BackupTooOld` | last backup older than 26 h | critical | pgBackRest sidecar | [alerts.md#backuptooold](alerts.md#backuptooold) |
| `ArchiveQueueFilling` | archive queue at 25 % of its maximum | warning | pgBackRest sidecar | [alerts.md#archivequeue](alerts.md#archivequeue) |
| `ArchiveQueueCritical` | archive queue at 50 %; repeats every 15 min | critical | pgBackRest sidecar | [alerts.md#archivequeue](alerts.md#archivequeue) |
| `WalArchivingPaused` | archiving paused, PITR has a gap (D-111) | critical | pgBackRest sidecar | [alerts.md#walarchivingpaused](alerts.md#walarchivingpaused) |
| `B2KeyExpiring` | a B2 key expires within 14 days | warning | pgBackRest sidecar | [alerts.md#b2keyexpiring](alerts.md#b2keyexpiring) |
| `AiBudget50`, `AiBudget80`, `AiBudget100` | AI spend at 50/80/100 % of $50 (D-026) | info, warning, critical | worker, `ai.budget.reconcile` (T0.8-92) | [alerts.md#budgets](alerts.md#budgets) |
| `OpsBudget80`, `OpsBudget100` | ops spend at 80/100 % of $10 (D-084) | warning, critical | worker (T0.8-18) | [alerts.md#budgets](alerts.md#budgets) |
| `WhatsAppBudget80`, `WhatsAppBudget100` | WhatsApp spend at 80/100 % of its cap (D-059) | warning, critical | worker (E9) | [alerts.md#budgets](alerts.md#budgets) |

Budget alerts are bands (50 ≤ x < 80, …), so crossing a threshold is one alert, not two.

**Metrics nobody exports yet.** The `dawwen_backup_*` gauges come from the pgBackRest sidecar (T0.6-06, through
node_exporter's textfile collector). `dawwen_budget_spent_ratio{scope}` comes from the worker job `ai.budget.reconcile`
every 15 minutes (`ai` and `ops`; `whatsapp` with E9). `dawwen_search_dirty_backlog` and `dawwen_search_dirty_oldest_seconds` come from the worker job
`search.dirty_sweep` at the start and the end of every run, each minute: the marks over all tenants and the age of the
oldest, without a tenant label. A worker reports them for 5 minutes after its last run, so only the worker that runs the
sweep has a value. The exporter metric names (`pg_replication_slot_*`, `pg_stat_archiver_*`, `node_vmstat_*`,
`probe_ssl_earliest_cert_expiry`) are those of the current upstream exporters; T0.8-04 checks them against the
versions it deploys and runs `pnpm test:alerts` after any change.

**Outside Prometheus.** The external uptime checker (T0.8-10) alerts when `/healthz` of prod or staging stops answering
and when a backup or restore-drill heartbeat does not arrive. Its alerts go to the owner's email directly.

### Security alerts

`apps/worker` runs `alerts.security` every minute (pg-boss, singleton). It reads the new `security_events` of every
tenant and fires by the rows of `infra/alerts/security.yaml` (06-quality §8.3):

| Row | Kinds | Fires | Runbook |
| --- | --- | --- | --- |
| `token-reuse` | `auth.refresh_reuse_revoked` | each event | [security-alerts.md#token-reuse](security-alerts.md#token-reuse) |
| `capture-credential-reuse` | `device.capture_credential_revoked` with `reason: reuse` | each event | [security-alerts.md#token-reuse](security-alerts.md#token-reuse) |
| `probe-credential-misuse` | `device.probe_credential_rejected` | each event | [security-alerts.md#probe-credential-misuse](security-alerts.md#probe-credential-misuse) |
| `grants` | new passkey, linked sign-in, changed email, capture or probe credential, WhatsApp bridge or number, inbox, calendar | each event | [security-alerts.md#new-grant](security-alerts.md#new-grant) |
| `sign-in-failures` | failed sign-ins, magic-link codes and step-ups | ≥ 5 in 15 min per tenant (system tenant: ≥ 20) | [security-alerts.md#sign-in-failures](security-alerts.md#sign-in-failures) |
| `rejected-inbound` | rejected WhatsApp webhooks and buttons, suspicious inbound email | ≥ 10 in 10 min, or the first after 7 quiet days | [security-alerts.md#rejected-inbound](security-alerts.md#rejected-inbound) |
| `rate-limit` | `rate_limit.exceeded` | ≥ 50 in 10 min | [security-alerts.md#rate-limit](security-alerts.md#rate-limit) |

- **Dedupe.** After an alert, the same kind of the same device stays quiet for an hour; counted rows dedupe per kind
  for the tenant. Later events add to `repeats` of the alert in `security_alerts`.
- **Delivery.** Alerts of a tenant go to its owner in the owner's language; those of the system tenant and of synthetic
  tenants go to the operator, `ALERT_EMAIL`. Every alert gets its own email, up to 20 an hour per recipient; the last
  email before the limit lists the rest, and past it the Security activity screen still has them. All alerts of one run
  share one push, up to 3 pushes an hour. Every row of `security_alerts` records what happened to each channel
  (`pending`, `sent`, `collapsed`, `rate_limited`, `failed`, `no_recipient`, `unavailable`); push is `unavailable` until
  F4.3.
- **Outbox and retries.** Each email and push is written to `security_alert_messages` as `pending` in the transaction
  that records its alerts, and becomes `sent` only once the provider took it. A failed or interrupted send is tried again
  by later runs with the same idempotency key (`security-alert/<message id>`), after 2, 4, 8 … 128 minutes, at most 8
  times and for 24 hours; then the message stays `failed` and its address and text are emptied. The hourly limits count
  messages, not attempts, so retries never exceed them. See
  [security-alerts.md#delivery-and-timing](security-alerts.md#delivery-and-timing).
- **Catch-up.** The worker keeps where it stopped per tenant (`security_alert_cursors`), 2 minutes behind the clock.
  After a stop it reads what it missed, up to 24 hours back.

The first sign-in failures land in the system tenant, so set `ALERT_EMAIL` in production.

### Tests

`pnpm check:alerts` (part of `pnpm check`) checks the shape of the rule files, that every runbook section exists, and
that every metric alert has a case that fires and one that stays silent in `infra/alerts/tests/metrics.yaml`.
`pnpm test:alerts` also runs `promtool check rules` and those cases as `promtool test rules` in the pinned Prometheus
image (Docker). The security rows are replayed over the fixture streams of `infra/alerts/tests/security-streams.yaml`
by `apps/worker/src/alerts/replay.test.ts`. CI's job "Alert rules" runs all of them on every pull request
(F0.8 AC 10).

**Changing a threshold:** edit the rule, then the case or stream that proves it, and the expected value in
`tools/scripts/check-alerts.test.ts` or `apps/worker/src/alerts/rules.test.ts`, which hold the numbers of the spec.

### Alert drill (planned, T0.8-19)

Each rule is fired once on staging; the report (rule, fired at, channel, dedupe result) is stored in
`docs/ops/drills/`. Rerun it after any rule change.

## Settings of the worker

| Variable | Meaning |
| --- | --- |
| `RESEND_API_KEY` | Secret. Resend key for alert mails. Empty in development: mails are printed in the worker's terminal |
| `MAIL_FROM` | Sender of alert mails, default `Dawwen <alerts@dawwen.toctive.com>` |
| `ALERT_EMAIL` | The operator's address, for alerts of the system tenant and of synthetic tenants |
| `ALERT_LOCALE` | `ar` (default) or `en`: the language of the operator's alerts |
| `ALERT_RULES_DIR` | Folder with `security.yaml`; the image sets `/app/alerts` |
| `WEB_ORIGIN` | Origin of the web app; alerts link to its devices screen |
| `RUNBOOK_BASE_URL` | Where alerts link the runbooks; default the repository on GitHub |

The worker reaches Resend through `egress-proxy` (`api.resend.com` is on the allow-list).
