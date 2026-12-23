# Server stack

Production and staging each run as one Docker Compose resource on a Coolify server, in the Coolify projects
`dawwen-prod` and `dawwen-staging` (02-architecture §8). The server is not chosen yet (open question O-INF-01), so
nothing that depends on it is fixed in the repository.

## Files

| File | What it is |
|---|---|
| `infra/compose/docker-compose.yml` | The stack. Production uses it as it is |
| `infra/compose/compose.staging.yml` | Smaller limits for staging: 1.5 GB and one CPU in total |
| `infra/compose/compose.dev.yml` | Local development (`pnpm dev:compose`): Postgres on `localhost:54329`, PowerSync on `localhost:8180`, the S3 API on `localhost:3900`, data in Docker volumes |
| `infra/compose/.env.example` | Every variable of the stack, with the values of local development. Generated |
| `infra/coolify/dawwen-prod.json`, `dawwen-staging.json` | The two Coolify resources: files, domains, variables that are not secret |
| `infra/powersync/service.yaml` | Settings of PowerSync; its streams are `sync.yaml` |

## Services

| Service | Image | Domain and port | Notes |
|---|---|---|---|
| `postgres` | `pgvector/pgvector:pg17` | none | Data in `$DAWWEN_DATA_ROOT/postgres`. Our own image follows (T0.6-04) |
| `migrate` | `dawwen-api` | none | Runs the migrations and loads the AI catalog, then exits |
| `api` | `dawwen-api` | `api.` → 8080 | Starts after `migrate` succeeded |
| `worker` | `dawwen-worker` | none | Starts after `migrate` succeeded |
| `web` | `dawwen-web` | the host itself → 8080 | |
| `powersync` | `journeyapps/powersync-service:1.31.1` | `sync.` → 8080 | Starts after `migrate` succeeded |
| `objectstore` | `dxflrs/garage:v2.6.0` | `s3.` → 3900 | Data in `$DAWWEN_DATA_ROOT/objects`. SPIKE-07 confirms the choice (T0.6-05) |
| `whatsapp-bridge` | `dawwen-whatsapp-bridge` | none | Profile `bridge`, off by default. The image does not exist yet (T9.3-01) |

No service publishes a port. Every service has a memory limit and reservation, a CPU weight, an OOM score and a
restart policy, with the numbers of 02-architecture §8.1.1. `migrate` alone has `restart: "no"`: Coolify must not start it
again after it has exited (SPIKE-15).

Not yet in the stack: the hardening settings, `egress-proxy` and the `internal: true` network (T0.6-17), `sandbox` and
`sandbox-long` (T0.6-18), `pgbackrest` (T0.6-06) and the telemetry services (T0.8-04). Until T0.6-17, `api` and `worker`
reach the internet directly. On Coolify an `internal` network does not stop that anyway; the firewall of the host does
(SPIKE-15).

## Variables

`tools/scripts/compose-env.ts` describes every variable; `pnpm env:example` writes `infra/compose/.env.example` from it,
and a test fails when the Compose files use another one. There are three kinds:

- **Secrets** (passwords and tokens): set once per environment in Coolify, marked as secret, and kept in the owner's password
  manager. They never go into the repository, a resource definition or a log.
- **Generated** (`POWERSYNC_CONFIG_B64`, `POWERSYNC_SYNC_CONFIG_B64`): the files of `infra/powersync` in base64.
  Coolify has no build step and no copy of the repository, so these files reach PowerSync this way.
  `pnpm compose:env` prints them.
- **Settings**: `ENVIRONMENT`, `DAWWEN_DATA_ROOT` in the resource definitions, `DAWWEN_IMAGE_TAG` from the deploy,
  the rest optional with a default.

### What depends on the server

| Variable | Default | Used for |
|---|---|---|
| `DAWWEN_DATA_ROOT` | `/srv/dawwen/prod`, `/srv/dawwen/staging` | The encrypted data volume (02 §9.1, T0.6-19) |
| `DAWWEN_HOST` | `dawwen.toctive.com`, `staging.dawwen.medisync-solutions.com` | The domains: the host itself, `api.`, `sync.` and `s3.` |

Both are read when the resource is rendered; set them in the environment of `pnpm coolify:render` to change them.
The data directories are not created by Docker: create `postgres`, `objects/meta` and `objects/data` under
`$DAWWEN_DATA_ROOT` on the unlocked volume once. A missing directory stops the service instead of writing to the
unencrypted disk.

## Coolify

```sh
pnpm coolify:render dawwen-staging
```

prints what the Coolify API receives (SPIKE-15):

- `compose`: the Compose file, for `PATCH /api/v1/services/{uuid}` as base64 `docker_compose_raw`. For staging it is
  `docker-compose.yml` with the values of `compose.staging.yml`. Every `${VAR}` stays, so Coolify fills it.
- `urls`: one domain per public service, for the same call. Set every domain explicitly: Coolify makes one up for a
  public service without one.
- `env`: the variables to set with `PATCH /api/v1/services/{uuid}/envs`, the generated ones included.
- `secrets`: the names that must already be set on the resource. The deploy can compare them with the keys the API lists.

The deploy (T0.7-05) uses this for every release; staging is set up in T0.6-09. Nothing has been deployed with these files
yet.

To check on the server, because SPIKE-15 did not try them: `configs` with `content` (the settings of Garage), `cpus`
(staging), and that services without a domain get none.

## Run the whole stack locally

The images come from GHCR, tagged with the commit (docs/images.md), or from `docker build` with the same name.

```sh
pnpm --silent compose:env > infra/compose/.env
DAWWEN_IMAGE_TAG=<commit> pnpm dev:compose --env-file infra/compose/.env up --detach --wait
```

`infra/compose/.env` is ignored by git. The roles of PowerSync's storage database come with T0.5-05 and T0.6-04;
until then `powersync` and `migrate` need the roles of `infra/postgres/dev-init.sql` and the `powersync_storage`
database of `infra/postgres/dev-powersync.sql`, which the development database has.
