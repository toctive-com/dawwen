# Runbook: metric alerts

One section per alert of `infra/alerts/*.rules.yaml`; each alert links here with `runbook_url`. What each alert
means and where it comes from is in [Observability](observability.md). The security alerts have their own runbook:
[security-alerts.md](security-alerts.md).

The longer procedures have their own runbooks ([the index](README.md)): [restore](restore.md),
[disk full](disk-full.md), [certificates](certificate.md), [the PowerSync slot](powersync-slot.md) and
[the WAL archive gap](wal-archive-gap.md). Key rotation is in [secrets.md](secrets.md). Nothing here asks for a secret in a
command line or a chat; read keys from the password manager into the Coolify UI.

## App

### DeadLetterJob

A job failed its last try and waits in the queue `dead_letters` for 90 days (02-architecture §6.1).

1. In Grafana (Queues), or with `psql` as the operator: `SELECT name, data->>'queue', created_on FROM pgboss.job WHERE
   name = 'dead_letters' ORDER BY created_on DESC LIMIT 20;` The job data holds ids only.
2. Find the cause in the logs of the worker by `job_id` (Loki: `{service="worker"} | json | job_id="<id>"`).
3. Fix the cause, then send the job again to its queue, or delete it when the work is no longer needed.

### HighErrorRate

More than 2 % of API requests answered 5xx over 10 minutes.

1. Grafana (API): which routes, since when. A deploy at that time? Roll back through Coolify (D-009).
2. Loki: `{service="api"} | json | status >= 500`, then follow a `trace_id` to Tempo.
3. Postgres down or out of connections shows as 5xx on every route: see [PostgresRestarted](#postgresrestarted) and
   [PostgresConnectionsHigh](#postgresconnectionshigh).

### PipelineSlow

The p95 of a capture, from the stored recording to its filed items, was above 25 s over the last hour (the NFR,
06-quality §8.4).

1. Grafana (Capture pipeline): which stage is slow. STT and extraction latency are the provider's; a fallback rate
   that rose points at one provider.
2. Queue age (Queues dashboard): jobs that wait are a worker problem, not a provider problem. Check the worker's memory
   and CPU, and the sandbox lanes.
3. If one provider is slow for long, change the model chain (03-ai §1); the capture never stops.

### HedgeCapReached

A step of the pipeline (`stt.transcribe`, `extract.items`) wanted a second request after 10 % of its calls today already
had one, so hedging of that task paused until midnight in Cairo (03-ai §2.1 rule 3). The first model of the chain is
slow far more often than its own p90 says.

1. Grafana (AI): `dawwen_ai_call_duration_seconds` by `model_id` for the task, and the fallback rate. Check the
   provider's status page.
2. If the first model stays slow, swap it: put the next model first in the chain (`DAWWEN_AI__<TASK>__MODEL`, or the
   settings of the tenant), 03-ai §1.3. Captures go on meanwhile, only slower.

### WindowSweepLate

The nightly `sync.window_sweep` (03:30 Cairo) has not completed for 26 hours (02-architecture §3.3). Devices then keep
rows that should have left their window, or miss rows that should have entered it.

1. Look for the job in `dead_letters` ([DeadLetterJob](#deadletterjob)) and in the worker's logs (`queue="sync.window_sweep"`).
2. Run it again by sending a job to the queue once the cause is fixed. It continues where it stopped.

### DefaultModelMissing

The last check of the catalog (after the daily `ai.catalog.sync` at 04:15 Cairo, and when a worker starts) found a model
of a default chain (`packages/ai/src/registry/defaults.ts`) that
OpenRouter no longer lists, whose announced end has passed, or that lost a capability its task requires (03-ai §1.6).
Calls still run: the model is skipped and the rest of the chain answers, or the default chain runs unchecked. Every
tenant relies on the defaults, so a person replaces it. The alert resolves after the first check that finds the model
again (`dawwen.ai.default_models_missing` goes to 0).

1. The worker's log names the task and the model: Loki `{service="worker"} |= "A default model is gone"`. `code` says
   why: `model_gone` (missing or ended), `unknown_model` or `missing_capability`.
2. Open an issue for it, and choose the replacement as 03-ai §6.6 says: a PR that changes `defaults.ts` with an eval
   report. Run `pnpm ai:catalog` in that PR so the snapshot agrees.
3. Tenants who chose the model themselves see a warning on it in Settings → AI models; the API refuses it for new
   saves.

### CatalogSyncLate

The daily `ai.catalog.sync` has not completed for 26 hours. The catalog keeps the last list, so nothing stops, but ended
models are not noticed.

1. Look for the job in `dead_letters` ([DeadLetterJob](#deadletterjob)) and in the worker's logs
   (`queue="ai.catalog.sync"`). An error that says OpenRouter lists far fewer models than are known is the guard
   against a broken answer: check OpenRouter's status before running it again.
2. Run it again by sending a job to the queue once the cause is fixed.

### SearchIndexBehind

An item has waited more than 30 minutes, for 10 minutes, for its search index to follow a write (02-architecture §2.1
*Text search*). Search then finds it by its old words, and an erased name (D-053) can still be found. The worker's
`search.dirty_sweep` is scheduled every minute, one run at a time, and rewrites up to 6,000 marked items per run,
shared among the tenants with marks (at most 500 each), within 240 seconds; the tenants served longest ago go first.
A mark with k marks before it in its tenant is rewritten within about 1 + ⌈k / s⌉ runs, s = min(500, 6,000 / n) for
n tenants with marks, and runs follow each other every max(1 minute, the run's time). A healthy sweep therefore stays
under the threshold while a run takes at most about a minute (a rewrite of about 10 ms or less) and the backlog is at
most about 30 tenants × 5,000 marks. The alert also fires when the backlog is larger than that, or the database slower:
the "Search index swept" log line says how many items a run rewrote, and `dawwen.job.duration` of
`queue="search.dirty_sweep"` how long it took. `dawwen.search.dirty_backlog` says how many
marks wait. A worker reports both gauges for 5 minutes after its last run; if every run fails before it reads the
backlog, the gauges go absent and this alert resolves, but the failed runs raise [DeadLetterJob](#deadletterjob).

1. Look for failed runs in `dead_letters` ([DeadLetterJob](#deadletterjob)) and in the worker's logs:
   `{service="worker"} |= "search index"`. "A search index rewrite failed" names the tenant; a lock timeout means a
   long transaction held the item, which the next run takes on by itself. `"code":"stopped"` on "Search index swept"
   means a run used its 240 s: the database is slow, or many items wait on locks.
2. If the backlog only grows, count it with `psql` as `dawwen_ops`:
   `SELECT tenant_id, count(*), min(created_at) FROM search_dirty GROUP BY tenant_id;` (ids and times only). A
   tenant whose marks never shrink points at an item that fails every time: find it in the logs by `tenant_id`.
3. Once the cause is fixed, the next run catches up by itself; nothing needs to be sent.

## Host

### DiskAlmostFull

A disk of the host is more than 80 % full: the Postgres volume or the object-store quota (02-architecture §8.1).

1. `df -h` on the host. Which directory grew: `du -xsh /srv/dawwen/<env>/*`.
2. The usual causes: the pgBackRest spool while B2 fails ([archive queue](#archivequeue)), WAL held by the PowerSync
   slot ([PowerSyncSlot](#powersyncslot)), audio of captures that did not process (02 §9.4.1).
3. Never delete files under the Postgres data directory by hand. The whole procedure: [disk-full.md](disk-full.md).

### HostMemoryLow

Less than 10 % of the host's memory is available. The kernel may soon kill a container; the ops stack and staging go
first, Postgres last (02-architecture §8.1.1).

1. `docker stats --no-stream`: which container uses more than its usual share. Other workloads on the host count too.
2. Follow [HostMemoryHeadroom](#hostmemoryheadroom).

### HostMemoryHeadroom

The host has had less than 1.5 GiB available, or has been reading memory back from swap, for 15 minutes. This is the
trigger of the `degraded` profile (02-architecture §8.1.1). It is never switched automatically.

1. Stop staging if it runs (it runs on demand, §8.5).
2. Set `DAWWEN_OPS_PROFILE=degraded` on the prod resource in Coolify and redeploy: Tempo off, Loki and Prometheus
   smaller. About 0.6–0.8 GB comes free.
3. If that is still short, the ladder of 02 §8.1.1 continues (Loki → rotated JSON files → OpenObserve), and the owner
   decides about the host (D-091).

### ContainerOomKilled

The kernel killed a process for lack of memory. Containers restart by themselves (`restart: unless-stopped`).

1. `journalctl -k | grep -i 'killed process'` on the host names the process; `docker ps -a` shows which container
   restarted.
2. A container that hits its own `mem_limit` again and again needs a new limit in the Compose file, inside the budget of
   02 §8.1.1. A host-wide shortage is [HostMemoryHeadroom](#hostmemoryheadroom).

### CertificateExpiring

A TLS certificate of prod or staging expires within 14 days. Coolify's proxy renews them by itself, so renewal has
failed.

1. Coolify: the proxy's logs for the domain. Usually DNS (Cloudflare) or a blocked HTTP challenge.
2. Fix it, then restart the proxy from Coolify and check the expiry date with the external uptime checker. The
   whole procedure: [certificate.md](certificate.md).

## Postgres

### PostgresRestarted

Postgres started again: an OOM kill, a crash or a deploy. It recovers by itself (`start_period: 60s`).

1. Was it a deploy? Then nothing to do.
2. Otherwise: [ContainerOomKilled](#containeroomkilled), and the Postgres log of the minute before.
3. After an unexpected restart, check that the API answers `/healthz` and that PowerSync reconnected (Sync dashboard).

### PostgresConnectionsHigh

More than 70 % of `max_connections` has been in use for 15 minutes. The budget is 65 of 67 usable connections
(02-architecture §8.1.1).

1. `SELECT usename, application_name, state, count(*) FROM pg_stat_activity GROUP BY 1, 2, 3 ORDER BY 4 DESC;`
2. Idle-in-transaction connections point at a bug; a second worker replica needs smaller pools.
3. The lasting fix is pgbouncer in transaction mode in front of the `api` and `worker` main pools (02 §8.1.1).

### PowerSyncSlot

The PowerSync replication slot retains more than 2 GiB of WAL, has had no reader for 30 minutes, or its `wal_status` is
`unreserved` or `lost` (02-architecture §3.3). WAL it holds sits on the volume with audio and the backup spool.

1. Is `powersync` running and healthy (Coolify, Sync dashboard)? Start it: it reads the slot again.
2. `lost`: Postgres invalidated the slot. Start `powersync`: it replaces the slot and copies everything again. If it
   does not, stop it, drop the slot, drop and recreate the database `powersync_storage`, and start it. Devices sync
   again; their pending commands stay in their upload queues. The commands: [powersync-slot.md](powersync-slot.md).

### WalArchive

Postgres failed to archive WAL (`pg_stat_archiver.failed_count` rose), or no segment was archived for 15 minutes.

1. pgBackRest's log in the `pgbackrest` sidecar. The usual cause is B2: an expired or wrong key, or B2 down.
2. Watch the archive queue ([archive queue](#archivequeue)); Postgres keeps running either way (D-111).
3. Run `pgbackrest check` after the fix.

## Backups

### BackupTooOld

The last successful backup is older than 26 hours.

1. The `pgbackrest` sidecar's log of the last scheduled run.
2. Fix the cause (B2 key, disk, a stopped sidecar), then start a backup by hand and wait for it.

### ArchiveQueue

The asynchronous WAL archive queue is at 25 % (warning) or 50 % (critical, repeated every 15 minutes) of
`archive-push-queue-max` (02-architecture §8.2). WAL is not reaching B2.

1. Usually a failed B2 key: rotate it (T0.6-08) and check with `pgbackrest check`.
2. At 100 % archiving pauses: [WalArchivingPaused](#walarchivingpaused).

### WalArchivingPaused

The archive queue reached its maximum: pgBackRest drops WAL so that Postgres and capture keep running (D-111). Point-in-
time recovery has a gap from now on.

1. Fix the cause ([archive queue](#archivequeue)).
2. Force a new full backup at once: the chain before the gap cannot be continued. Then `pgbackrest check`.
3. Note the gap (from, to) in `docs/ops/incidents/`: a PITR target inside it cannot be reached. The commands:
   [wal-archive-gap.md](wal-archive-gap.md).

### B2KeyExpiring

A Backblaze B2 application key expires within 14 days.

1. Create the new key in B2 with the same capabilities and bucket scope (02 §8.2).
2. Put it in Coolify (and the password manager), redeploy the sidecar, run `pgbackrest check`, then delete the old key.

## Budgets

### Budgets

Spend reached a threshold of its monthly cap: AI 50/80/100 % of $50 (D-026), ops 80/100 % of $10 (D-084), WhatsApp
80/100 % of its cap (D-059).

1. The AI cost dashboard: which task, model or capture spent it.
2. AI at 100 %: the cheaper model chain is in use (03-ai §8.2) and capture keeps working. Raise the cap only as an owner
   decision (`settings.budget_changed`).
3. Ops at 100 %: probes and smoke skip AI calls until the month ends (06-quality §2.7.1). WhatsApp at 100 %: outbound
   sends are held; inbound capture continues.

### AiCostDrift

On a completed UTC day, the AI cost that Dawwen recorded (`ai_usage`) and what OpenRouter charged the key differ by more
than 1 % and more than $0.001 (F0.8-AC3). The worker job `ai.cost.reconcile` compares the last three days every day at
04:30 Cairo, per key: `scope="ai"` is the main key against the real tenants, `scope="ops"` the ops key against the
synthetic tenants (D-084). A run that could not read every day of a scope from OpenRouter (logged as `A day could not
be compared with OpenRouter`, and the job fails) leaves that scope's gauge at its last value, so the alert never clears
without a full check.

1. Read the day's rows: `SELECT * FROM ai_cost_reconciliations WHERE mismatch ORDER BY day DESC, model NULLS FIRST`
   (system tenant). `model` NULL is the day's total; the other rows say which model drifted.
2. `our_cost_unknown > 0` with OpenRouter higher: streams that broke off and whose late usage fetch never completed
   (T0.8-07). Find them with `cost_usd IS NULL AND generation_id IS NOT NULL` on that UTC day; their cost is on
   OpenRouter's generation page. The next run clears the mismatch once they are completed.
3. OpenRouter higher and no unknown costs: calls that wrote no `ai_usage` row, or another client using the same key
   (CI evals have their own key, D-029). Check that `OPENROUTER_KEY_HASH` is the hash of the key the api uses.
4. Ours higher: estimated costs (`cost_source='estimated'`) above OpenRouter's price, or a key hash that names another
   key. A model OpenRouter does not list for the key at all points to the hash.
5. The budget (`ai_budgets.spent_usd`) follows `ai_usage`, not OpenRouter: correct the rows, and the 15-minute budget
   reconciliation and the hourly rollups (`ai.usage.rollup`) follow.
