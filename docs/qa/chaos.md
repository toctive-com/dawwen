# Chaos and durability suite

`tools/scripts/chaos/` breaks the stack on purpose and checks that it survives: Postgres restarts and crashes, a worker
dies in the middle of a job, the object store goes away, the network flaps, and Backblaze B2 fails for "48 hours"
(T0.6-14, [06-quality](../plan/06-quality.md) §2.1). It is the chaos/durability suite that every milestone exit from
M1 needs, passed in the week of the exit (06-quality §10.3, [milestone exit](checklists/milestone-exit.md)).

**Only on the ephemeral stack (06-quality §2.7, D-023).** The suite starts its own stack on the computer it runs on and
removes it afterwards. It refuses a Docker that is not local (`DOCKER_HOST` or a Docker context over TCP or SSH), so it
can never reach the server, staging or production. It needs no secret and no account: every key and password in it is
a public throwaway.

## Run it

```sh
pnpm chaos                          # builds the images, runs every scenario, removes the stack (about 15 minutes)
pnpm chaos --list                   # the scenarios
pnpm chaos worker-crash             # some of them, by name
CHAOS_BUILD=0 CHAOS_KEEP=1 pnpm chaos archive-outage   # the images that are there; leave the stack running
pnpm chaos:compose logs postgres    # any `docker compose` command on that stack; `down --volumes` removes it
```

The report goes to `tools/scripts/build/chaos/` (`report.md`, `report.json`, and `stack.log` when a run broke off) and
to the summary of the workflow run. A run fails when a scenario fails, or when none ran. `nightly.yml` runs it every
night in the job "Chaos" and opens an issue when it fails ([nightly checks](nightly.md)).

## The stack

`infra/compose/compose.chaos.yml` on top of `docker-compose.yml` and `compose.e2e.yml`: every service of production,
built from the checkout, with the fake AI providers, under the Compose project `dawwen-chaos`. It publishes no port and
leaves out `edge`, `web` and `csp-reports`; the scripts reach every service through `docker compose exec`, so a chaos run
and a browser-test run can share a computer. It adds:

- `b2`, a stand-in for Backblaze B2: HTTPS (pgBackRest speaks nothing else to S3) in front of the bucket
  `dawwen-chaos-b2` of `objectstore`, with its own key;
- the pgBackRest repository on `b2` (`PGBACKREST_REPO1_*`, encrypted), which production gets with T0.6-06;
- the archive bound scaled down from 8 GB to 128 MB and `archive-timeout` from 60 s to 5 s, so 48 hours of WAL fit into
  a minute.

The marks that scenarios write live in a database `chaos` beside `dawwen`; jobs are real jobs of the worker.

## Scenarios

| Scenario | What breaks | What must hold |
|---|---|---|
| `postgres-restart` | Postgres restarts cleanly, then is killed (SIGKILL) and started | No committed row is lost; Postgres takes writes, the API serves a request that writes, the worker finishes a new job and PowerSync replicates again, each within its budget |
| `worker-crash` | The worker is killed while a job (`sync.window_sweep`) is inside its first query, held by a lock | The job is not marked done, the next worker runs it again and finishes it, nothing goes to the dead letters |
| `objectstore-outage` | `objectstore` stops for 30 s | Postgres and the API keep serving throughout, a write to the store is refused in under 2 s rather than hanging, the object written before reads back whole afterwards |
| `network-flapping` | Postgres, then the object store, are taken off the network five times for 4 s (connections hang, as on a lost route) | The API stays alive throughout, everything works again afterwards, and no container crashed or restarted |
| `duplicate-webhook` | A provider delivers the same webhook once, again, and three times at once | Every delivery is acknowledged, and the event has exactly one effect. **Pending** until the first webhook route: calendar (T4.6-07, M2), email (T1.7-01), WhatsApp (T9.2-01); each adds itself to `WEBHOOKS` |
| `archive-outage` | B2 fails, as three separate cases: unreachable, the key expired, the key's scope lost the bucket (F0.6 AC 11, D-111) | Postgres takes every write; the WAL queue passes 25 % and 50 % of its bound and is dropped there, staying bounded; when B2 is back, archiving resumes, a fresh full backup completes, a point-in-time restore after it succeeds, and one to a moment inside the gap is refused |

Every probe is bounded: a request inside the stack gives up after 5 s and its `docker exec` is killed after 15 s, so a
hanging service fails a check instead of stalling the run.

Each scenario names what it could not check yet because the part does not exist ("not checked yet" in the report). They
do not fail a run, and they shrink as the parts land:

- the 3-day offline backlog drain of 06-quality §2.1 and §2.7 (about 120 captures made offline over three days, then
  uploaded and processed on the ephemeral stack): it needs the upload route and the uploader, and its scenario is the
  "3-day backlog chaos script" of T1.2-12 (M1), which joins `SCENARIOS` here;
- capture uploads that resume after an outage or a flapping network: the upload route (F1.2);
- a pipeline stage killed mid-way, and `capture.create` and the pipeline during a B2 outage: F1.2 and F2.1;
- the archive-queue and object-store alerts firing: their gauges come from the backup exporter of T0.6-06 and are
  evaluated by the telemetry stack (T0.8-04); the suite checks that the queue reaches both thresholds;
- the archive-recovery check of T0.6-06 that forces the full backup after a gap by itself: the suite takes it as the
  [runbook](../ops/wal-archive-gap.md) does.

## What it found

The first run found that Postgres, as process 1 of its container, took the exit of pgBackRest's detached asynchronous
`archive-push` for a crashed backend and restarted the whole server on every failed push to B2, the opposite of D-111.
Postgres now runs under an init process (`init: true` in `docker-compose.yml`).

## Add a scenario

1. Write `tools/scripts/chaos/scenarios/<name>.ts`: a `Scenario` with a name, a title, what it `covers` (the AC tag and
   `T0.6-14` or the task that adds it), and `run(context)`. Break something through `context.stack`, then check with
   `context.check` (fails the scenario and goes on) or `context.require` (stops it); `expectRecovered` checks every
   part of the stack. Name what you cannot check yet with `context.gap`.
2. Mend what you broke in `run`; the runner also heals the stack after each scenario (`heal` in `run.ts`: every service
   started and back on the network, the buckets and keys as they were).
3. Add it to `SCENARIOS` in `run.ts` and to the list in `run.test.ts`, and run it locally once.
