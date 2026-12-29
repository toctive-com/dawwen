# Server stack

Production and staging each run as one Docker Compose resource on a Coolify server, in the Coolify projects
`dawwen-prod` and `dawwen-staging` (02-architecture §8). The server is not chosen yet (open question O-INF-01), so
nothing that depends on it is fixed in the repository.

The runbooks for running it (deploy and rollback, restore, disk full, certificates, unlocking the encrypted volume,
upgrading Coolify, the PowerSync slot, a gap in the WAL archive) are in [docs/ops/](ops/README.md); how mobile, web and
desktop releases go out is in [docs/release.md](release.md).

## Files

| File | What it is |
|---|---|
| `infra/compose/docker-compose.yml` | The stack. Production uses it as it is |
| `infra/compose/compose.staging.yml` | Smaller limits for staging: 1.75 GB and one CPU in total |
| `infra/compose/compose.dev.yml` | Local development (`pnpm dev:compose`): Postgres on `localhost:54329`, PowerSync on `localhost:8180`, the S3 API on `localhost:3900` with the bucket `dawwen-dev` and a public key of development (`pnpm dev:objectstore`), data in Docker volumes |
| `infra/compose/compose.e2e.yml` | The stack of the browser tests (`pnpm e2e:compose`): every service, built from the checkout, with `AI_FAKE=1`, behind an HTTPS `edge` on `localhost:8090` (API) and `localhost:8091` (web) ([dev-setup](dev-setup.md#end-to-end-tests)) |
| `infra/compose/.env.example` | Every variable of the stack, with the values of local development. Generated |
| `infra/coolify/dawwen-prod.json`, `dawwen-staging.json` | The two Coolify resources: files, domains, variables that are not secret |
| `infra/coolify/env.schema` | Every variable Coolify sets, by service, by name only, marked secret, generated or plain. Generated |
| `infra/postgres/image/` | The Postgres image: settings, roles, pgBackRest ([below](#postgres)) |
| `infra/postgres/dev-init.sql` | The public passwords of the roles, for development and tests |
| `infra/powersync/service.yaml` | Settings of PowerSync; its streams are `sync.yaml` |
| `infra/compose/baseline-exemptions.yml` | The reviewed exceptions to the hardening baseline ([below](#hardening)) |
| `infra/egress/squid.conf`, `allowlist.txt` | The egress proxy and the hosts `api` and `worker` may reach ([below](#egress)) |
| `infra/sandbox/build-ffmpeg.sh` | The ffmpeg of the `sandbox` image: file protocol only, the allowed formats only ([docs/sandbox.md](sandbox.md)) |
| `infra/host/` | The encrypted data volume and the firewall rules of the host, run by the owner ([docs/ops/host.md](ops/host.md)) |

## Services

| Service | Image | Domain and port | Notes |
|---|---|---|---|
| `postgres` | `ghcr.io/toctive-com/dawwen-postgres` | none | Data in `$DAWWEN_DATA_ROOT/postgres`, WAL spool in `pgbackrest-spool` |
| `migrate` | `dawwen-api` | none | Runs the migrations and loads the AI catalog, then exits |
| `api` | `dawwen-api` | `api.` → 8080 | Starts after `migrate` succeeded |
| `worker` | `dawwen-worker` | none | Starts after `migrate` succeeded. Both spools in `$DAWWEN_DATA_ROOT/media-spool` |
| `sandbox` | `dawwen-sandbox` | none, `network_mode: none` | Opens files from outside: voice notes up to 600 s, images, mail ([docs/sandbox.md](sandbox.md)) |
| `sandbox-long` | `dawwen-sandbox` | none, `network_mode: none` | The same for meetings and long files, at the lowest priority |
| `web` | `dawwen-web` | the host itself → 8080 | Also serves the app-association files of `/.well-known` ([below](#app-association-files)) |
| `powersync` | `journeyapps/powersync-service:1.31.1` | `sync.` → 8080 | Starts after `migrate` succeeded ([below](#powersync)) |
| `powersync-compact` | the same | none | Runs PowerSync's `compact` every night at 04:30 Africa/Cairo ([below](#powersync)) |
| `objectstore` | `docker.io/dxflrs/garage:v2.6.0` | `s3.` → 3900 | Data in `$DAWWEN_DATA_ROOT/objects`. SPIKE-07 confirms the choice (T0.6-05) |
| `egress-proxy` | `ubuntu/squid:7.2-26.04_stable` | none | The only way out for `api` and `worker` ([below](#egress)) |
| `whatsapp-bridge` | `dawwen-whatsapp-bridge` | none | Profile `bridge`, off by default. The image does not exist yet (T9.3-01) |

No service publishes a port. Every service has a memory limit and reservation, a CPU weight, an OOM score and a
restart policy, with the numbers of 02-architecture §8.1.1. `migrate` alone has `restart: "no"`: Coolify must not start it
again after it has exited (SPIKE-15).

Not yet in the stack: the `pgbackrest` service and the backup repository (T0.6-06) and the telemetry services (T0.8-04).

## Hardening

Every service has the baseline of 02-architecture §8.1.2 item 1: a `user` that is not root, `read_only: true` with a
`tmpfs` on `/tmp`, `cap_drop: [ALL]`, `no-new-privileges`, a `pids_limit`, and the limits above. No service is
privileged, uses a namespace of the host or mounts the Docker socket.

| Service | User | Writable |
|---|---|---|
| `postgres` | 999 (`postgres` of the image) | its data and spool directories, `/var/run/postgresql` |
| `migrate`, `api`, `web`, `whatsapp-bridge` | 65532 (`nonroot` of distroless) | `/tmp` |
| `worker` | 65532 | `/tmp`, `in/` of both spools, and what it deletes in `out/` |
| `sandbox`, `sandbox-long` | 65533, in the group 65532 of `worker` | `/tmp`, `/work` (a tmpfs of 256 or 512 MB), `out/` of the spool of its lane |
| `powersync`, `powersync-compact` | 901 (of the image) | `/tmp` |
| `objectstore` | 1000 | its data directories, and its root (exemption) |
| `egress-proxy` | 584792 (of the image) | `/tmp` |

A service may miss a key only with an entry in `infra/compose/baseline-exemptions.yml`: the service, the key and why.
The owner reviews that file (CODEOWNERS). Today there is one: `objectstore` has a writable root, because Compose can write
its `configs` only into such a container, and the Garage image has no shell to write the file anywhere else.

```sh
pnpm compose:lint            # production and staging, as Coolify receives them
pnpm compose:lint file.yml   # any other Compose file
```

checks, and names the service:

- the baseline keys, or an exemption; an exemption that is no longer needed fails too;
- no privileged container, host namespace, Docker socket or published port, with or without an exemption;
- the connection budget of 02 §8.1.1: the `DB_POOL_*` variables and the label `dawwen.db-connections` of all
  services, times their replicas, at most `max_connections` − 9 (read from the `-c` of the Postgres command or its
  config file in `infra/postgres/image`). A service with a `postgres://` URL must declare one or the other. The label
  holds what no pool variable covers: PowerSync's 16, the 5 of its `compact`, `migrate`'s 1, and for now the pools of `api` (17) and `worker`
  (19), which move to `DB_POOL_*` once the apps read their sizes from it. A second `worker` replica fails the check;
- the egress layout below: only `egress-proxy` on a network with a route out, no `network_mode` other than `none`;
- `sandbox` and `sandbox-long`: `network_mode: none`, no secret, no variable but their own settings, no `env_file` or
  `secrets`, one mount (the spool at `/spool`) and a CPU quota ([docs/sandbox.md](sandbox.md));
- the signing key (`JWT_SIGNING_*`) reaches `api` only (02 §8.4), under its own name or as `${JWT_SIGNING_…}` in
  another variable.

`pnpm check` and the `Infra` workflow run it; its tests include one Compose file per rule that must fail
(`tools/scripts/fixtures/compose-lint`, F0.6 AC 9).

## Egress

`api` and `worker` reach the internet only through `egress-proxy` (02 §8.1.2 item 7). They have `HTTPS_PROXY` and
`NODE_USE_ENV_PROXY=1`: Node 26's `fetch` ignores the proxy variables without the second one (checked for T0.6-17).

| Port of `egress-proxy` | Reaches |
|---|---|
| 3128 | The hosts of `infra/egress/allowlist.txt` |
| 3129 | Any public host, for addresses users give (CalDAV, Web Push; `safeFetch` of 02 §9.5, T4.3-16) |

Both accept only `CONNECT` to port 443, and never to a private, loopback or link-local address. A new vendor host goes
into `allowlist.txt` in the pull request that starts using it; a redeploy passes the file on as `EGRESS_ALLOWLIST_B64`.

In plain Docker (CI, a local stack) the networks enforce this: `backend` is `internal: true`, and only `egress-proxy` is
also on `egress`, which has a route out. A test starts the proxy and checks it from a container on `backend`. **On
Coolify they do not:** Coolify adds every service to a network of its own that reaches the internet (SPIKE-15). There
the firewall of the host closes the way around the proxy; the owner sets it up with `infra/host/` as
[docs/ops/host.md](ops/host.md) describes. `pnpm compose:lint` checks only the layout that Compose declares.

## PowerSync

`infra/powersync/service.yaml` holds the settings of the service and `sync.yaml` its streams, which `pnpm sync:config`
generates from `packages/db/src/registry.ts` (02 §3.3, [sync.md](sync.md)). Both arrive in base64 ([variables](#variables)).

| What | Where it comes from |
|---|---|
| The replication role `powersync_repl` (`REPLICATION`, no `BYPASSRLS`) and the database `powersync_storage` with its owner | `infra/postgres/image` ([below](#postgres)) |
| The publication `powersync`, and for each synced table the policy that lets `powersync_repl` read it | Every run of `migrate` (`packages/db/src/replication.ts`); `pnpm db:lint` compares them with the registry |
| The public keys of device tokens | `PS_JWKS_URI`: `http://api:8080/.well-known/jwks.json` inside the stack, `http://host.docker.internal:8080/…` in development, where the API runs on the computer. Only `aud=powersync` is accepted; the API's own tokens (`aud=api`) get 401 |
| Usage reports to the vendor | Off (`telemetry.disable_telemetry_sharing`); the log says `Anonymous telemetry is currently: disabled` |
| Pools | Source 2, storage 5, `max_data_fetch_concurrency` 5 (SPIKE-02). The service opens more than its pools, up to 5 and 11, which the label `dawwen.db-connections: 16` counts in the budget |

Only `/sync/stream`, `/sync/checkpoint-request` and `/write-checkpoint2.json` belong on `sync.`; the admin API
(`/api/*`, token `POWERSYNC_ADMIN_TOKEN`) and the probes (`/probes/*`) share the port and are closed at the proxy
(T0.6-03). Devices get their token from `GET /v1/sync/token` of the API ([api.md](api.md#sync-token)).

**`compact`.** PowerSync keeps the old text of a changed or deleted row in its storage until `compact` runs (SPIKE-02,
02 §9.4.1). `powersync-compact` runs it every night at 04:30 Africa/Cairo, after `sync.window_sweep` (03:30) and the
retention jobs, in its own container (512 MB; 160 MB in staging, where starting it alone takes about 120 MB), so a
large compaction cannot take memory from `powersync`. A shell waits and reads the clock of Cairo at least every hour,
so a change of daylight saving time still runs it at 04:30. It gets the storage only: the replication role and the
admin token are placeholders there. Each run writes one log line `powersync.compact` with `code` and `duration_s`; a
failed run waits for the next night. To run it now:

```sh
docker compose exec powersync-compact \
  node service/lib/entry.js --rust-addon rust/open_edition_js_entrypoint.node compact
```

`tools/scripts/powersync.integration.test.ts` starts `postgres`, `powersync` and `powersync-compact` with these files and
checks a sync per tenant, the refused audience, the usage reports, the connections of both services against their
labels, `compact` with the memory of staging, and the time the scheduler counts to 04:30.

## Variables

`tools/scripts/compose-env.ts` describes every variable; `pnpm env:example` writes `infra/compose/.env.example` and
`infra/coolify/env.schema` (the names per service) from it, and a test fails when the Compose files use another one.

`pnpm check:service-env` (part of `pnpm check`, `tools/scripts/service-env.ts`) compares each service with the env
schema its code parses at start (`apps/<app>/src/env.ts`; `migrate` uses `migrateEnvSchema`, `web` the `env "…"` of
its templates). For production and staging as Coolify receives them, and for the local stacks of `pnpm dev:compose` and the browser tests, it fails when:

- a variable of the schema is not passed and is not kept at its default on purpose (`keep` in the script, with the
  reason: `HOST`, `PORT`, `MAIL_FROM` and the paths of the images);
- the Compose file passes a variable the schema does not read (the proxy variables that Node reads are allowed for
  `api` and `worker`);
- the environment, filled with the values of `.env.example` and the resource definition, does not pass the schema. This
  catches a variable needed only outside development: the signing key, `AUTH_HASH_KEY` and `RESEND_API_KEY` of `api`.

A new service fails the check until it has an entry in `READERS` of the script.

How secrets are made, set in Coolify, rotated and escrowed: [docs/ops/secrets.md](ops/secrets.md). There are three kinds:

- **Secrets** (passwords and tokens): set once per environment in Coolify, marked as secret, and kept in the owner's password
  manager. They never go into the repository, a resource definition or a log.
- **Generated** (`POWERSYNC_CONFIG_B64`, `POWERSYNC_SYNC_CONFIG_B64`, `EGRESS_SQUID_CONFIG_B64`,
  `EGRESS_ALLOWLIST_B64`): the files of `infra/powersync` and `infra/egress` in base64. Coolify has no build step and no
  copy of the repository, and Compose cannot write `configs` into a container with a read-only root, so these files
  arrive this way. `pnpm compose:env` prints them.
- **Settings**: `ENVIRONMENT`, `DAWWEN_DATA_ROOT` and `WEB_ORIGIN` (`https://<host>`) in the resource definitions,
  `DAWWEN_IMAGE_TAG` from the deploy, `JWT_SIGNING_KID` and `JWT_PUBLIC_KEYS` set by the owner in Coolify with the
  signing key (02 §8.4; public, but they change only with the key), the rest optional with a default.
  `DAWWEN_SIGNUP_MODE` stays `closed` in production; the API refuses to start otherwise.

### What depends on the server

| Variable | Default | Used for |
|---|---|---|
| `DAWWEN_DATA_ROOT` | `/srv/dawwen/prod`, `/srv/dawwen/staging` | The encrypted data volume (02 §9.1, T0.6-19) |
| `DAWWEN_HOST` | `dawwen.toctive.com`, `staging.dawwen.medisync-solutions.com` | The domains: the host itself, `api.`, `sync.` and `s3.` |

Both are read when the resource is rendered; set them in the environment of `pnpm coolify:render` to change them.
The data directories are not created by Docker: create `postgres`, `pgbackrest-spool`, `objects/meta`,
`objects/data`, `media-spool/short` and `media-spool/long` under `$DAWWEN_DATA_ROOT` on the unlocked volume once.
`postgres` and `pgbackrest-spool` belong to the user 999 (`postgres` in the image), `objects/meta` and `objects/data` to
the user 1000, and `pgbackrest-spool` needs a quota of 10 GB (02 §8.2; host work, T0.6-19). A missing directory stops
the service instead of writing to the unencrypted disk; the media spool holds recordings and mail while they are
converted, so it belongs on the encrypted volume as well ([docs/ops/host.md](ops/host.md)).

The media spool is one-way ([docs/sandbox.md](sandbox.md)): `in/` belongs to `worker` (65532) and the sandboxes only
read it through the group 65532; `out/` belongs to the sandboxes (65533), with the group's read and write and the
setgid bit, so the worker reads and deletes the outputs. As root on the host, once, and again on a spool made while
both ran as 65532:

```sh
cd "$DAWWEN_DATA_ROOT/media-spool"
for lane in short long; do
  mkdir -p "$lane/in" "$lane/out"
  chown 65532:65532 . "$lane" "$lane/in" && chmod 0750 . "$lane" "$lane/in"
  chown 65533:65532 "$lane/out" && chmod 2770 "$lane/out"
done
```

Stop `worker`, `sandbox` and `sandbox-long` while you do it. Old entries in `in/` and `out/` keep their owner 65532;
the worker's sweep deletes them within the hour. `pnpm images sandbox worker` checks the same owners in the images.

### App-association files

`web` serves `/.well-known/apple-app-site-association` and `/.well-known/assetlinks.json` as `application/json`, with no
redirect, for the passkeys of the apps, the emailed link opening them (D-014, T0.4-05) and the app links of the route
registry, whose paths `pnpm route-map` writes into the `applinks` components ([navigation.md](navigation.md#links)). Caddy fills
`infra/web/well-known/` from three optional variables when it serves them, so one image works for every environment:

| Variable | Default (a placeholder) | Real value |
|---|---|---|
| `WELL_KNOWN_APPLE_APP_IDS` | `TEAMID0000.com.toctive.dawwen` | `<Team ID>.<bundle id>`, comma-separated. The Team ID is in the Apple Developer account (Membership details), the bundle ids in its Identifiers. |
| `WELL_KNOWN_ANDROID_PACKAGE` | `com.toctive.dawwen` | The application id in the Play Console. |
| `WELL_KNOWN_ANDROID_CERT_SHA256` | 32 zero bytes | The SHA-256 fingerprints of the app signing key and of the upload key, comma-separated: Play Console → Test and release → App integrity. |

The store accounts do not exist yet (D-015), so every environment serves the placeholders and no app can claim the
domain. Set the real values in Coolify when the accounts exist; they are public, not secrets. `pnpm images web` and the
web E2E check both files.

## Postgres

`infra/postgres/image` builds `ghcr.io/toctive-com/dawwen-postgres`: `pgvector/pgvector:pg17` with pgBackRest, the settings
and the roles. Its tag is `17-` and a hash of that directory, not the commit: Compose recreates a container whose image
changed, and Postgres should restart only when its own image did. CI publishes a tag once and never moves it. After a
change in the directory, the unit test `postgres-image` prints the new tag for `docker-compose.yml`.

| File | What it sets |
|---|---|
| `common.conf` | `wal_level=logical`, 70 connections (3 for the superuser), `max_slot_wal_keep_size=15GB` (02 §3.3), `max_wal_size=2GB`, archiving every 5 minutes, UTC |
| `production.conf` | Memory for the limit of 2.5 GB: `shared_buffers` 768 MB, `work_mem` 16 MB, `maintenance_work_mem` 256 MB (02 §8.1.1) |
| `small.conf` | Memory for 512 MB: staging, development and tests |
| `pg_hba.conf` | The superuser only through the socket inside the container; the other roles over the network with a password |
| `roles.sql` | The roles of 02 §9.2 and the extensions `vector`, `pg_trgm`, `citext`, `pgcrypto` |
| `dawwen-roles` | Runs `roles.sql`, creates the database `powersync_storage` and sets the passwords |
| `pgbackrest.conf`, `pgbackrest-archive-push` | WAL archiving: asynchronous, through the spool, at most 8 GB waiting (02 §8.2) |

**Roles and passwords.** When the data directory is created, `dawwen-roles` makes the roles of 02 §9.2 and sets the
password of each role whose variable the container has: `DB_OWNER_PASSWORD`, `DB_APP_PASSWORD`, `DB_OPS_PASSWORD`,
`POWERSYNC_DB_PASSWORD`, `POWERSYNC_STORAGE_DB_PASSWORD`. `dawwen_auth` and `dawwen_reporting` get theirs when a service
uses them; until then they cannot sign in. `dawwen_owner` may become `dawwen_reporting_owner`, without its rights, so
that `migrate` can make the views of dashboards as their owner ([observability](observability.md#dashboards-that-read-postgres));
no other role is a member of another. After a new password in Coolify, or a change to `roles.sql`, redeploy and run
it again; it changes nothing else:

```sh
docker compose exec postgres dawwen-roles
```

**Not process 1.** The service runs under Docker's init process (`init: true`). pgBackRest's asynchronous `archive-push`
leaves a detached process behind, which process 1 inherits; Postgres takes such a child that exits with an error for a
crashed backend and restarts, so as process 1 it would restart on every failed push to B2. The
[chaos suite](qa/chaos.md) checks that a B2 outage never stops it (D-111).

The superuser `postgres` cannot sign in over the network, even with its password: use
`docker compose exec postgres psql dawwen` on the server (`pnpm dev:compose exec postgres psql dawwen` locally).

**WAL archiving.** `archive_command` runs `pgbackrest-archive-push`. Until T0.6-06 sets a repository
(`PGBACKREST_REPO1_*`), it accepts every segment without keeping it, so `pg_wal` does not grow, and a point-in-time restore is
not possible yet. Then pgBackRest pushes from the spool in the background, and drops WAL when more than 8 GB waits: the
backups get a gap, Postgres keeps running (D-111).

## Coolify

```sh
pnpm coolify:render dawwen-staging
```

prints what the Coolify API receives (SPIKE-15):

- `compose`: the Compose file, for `PATCH /api/v1/services/{uuid}` as base64 `docker_compose_raw`. For staging it is
  `docker-compose.yml` with the values of `compose.staging.yml`. Every `${VAR}` stays, so Coolify fills it, except in
  volume sources: Coolify 4.7.13 refuses a source with `${` (422, "possible command injection"), so the render writes
  the resource's `DAWWEN_DATA_ROOT` there.
- `urls`: one domain per public service, for the same call. Set every domain explicitly: Coolify makes one up for a
  public service without one.
- `env`: the variables to set with `PATCH /api/v1/services/{uuid}/envs/bulk` (`{"data": [{key, value, is_literal}]}`;
  add `is_shown_once` for a secret), the generated ones included. The bulk call answers 201 with the keys it set.
- `secrets`: the names that must already be set on the resource. The deploy can compare them with the keys the API lists.
- `owner`: the required variables that are not secret but that only the owner sets in Coolify (`JWT_SIGNING_KID`,
  `JWT_PUBLIC_KEYS`), to compare the same way.

The deploy (T0.7-05) uses this for every release; staging is set up in T0.6-09. Until the workflow exists, the owner
sends the same calls by hand: [docs/ops/deploy.md](ops/deploy.md).

Staging was first deployed this way on 2026-12-26 (T0.6-09), from main at `766a44d`:

- A token limited to the project can change, set variables of and deploy a resource, but **cannot create** one on the
  server that runs Coolify (403, "Only an admin can place resources on the server that runs Coolify"). The owner
  creates the empty Docker Compose resource in the dashboard once; everything after that goes through the token.
- `configs` with `content` (the settings of Garage) and `cpus` work. Services without a domain get none.
- Web, API, sync and the object store answer on their domains with Let's Encrypt certificates (DNS-only records;
  Cloudflare's free certificate does not cover `api.staging.dawwen.…`).
- **Coolify routes some images as its own templates.** An image whose name up to the first `:` is exactly
  `dxflrs/garage` (also `minio/minio`, `pgsty/silo`, `svhd/logto` and a few more: `SPECIFIC_SERVICES` in Coolify's
  `bootstrap/helpers/constants.php`) gets its domains from template variables (`GARAGE_S3_API_URL`, …), not from the
  Domains setting. Without them Coolify writes no Traefik labels, and `s3.` answered 503 "no available server" with
  Traefik's default certificate. The Compose file therefore names the image `docker.io/dxflrs/garage`, the same image,
  and a test of `tools/scripts/coolify.test.ts` refuses a template name. The dashboard's "Preview Generated Compose"
  shows the labels Coolify will write.
- With the whole stack running, the host's available memory went from 3.4 GB to 3.1 GB, and swap did not grow.

Still to do on the server, as root, because they need a shell there: the encrypted volume and the egress firewall
([docs/ops/host.md](ops/host.md#staging)).

## Run the whole stack locally

The images come from GHCR, tagged with the commit (docs/images.md), or from `docker build` with the same name.

```sh
pnpm --silent compose:env > infra/compose/.env
DAWWEN_IMAGE_TAG=<commit> pnpm dev:compose --env-file infra/compose/.env up --detach --wait
```

`infra/compose/.env` is ignored by git. Postgres is built from `infra/postgres/image` on this computer, so it never
waits for CI.
