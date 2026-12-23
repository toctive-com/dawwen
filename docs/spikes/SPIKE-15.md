# SPIKE-15: Coolify host and platform

**Question.** Can Dawwen run on the owner's existing Coolify server the way 02-architecture §8 plans: Compose features,
proxy behaviour for streams, secrets, scoped API tokens, network isolation, and enough free memory?

**Result: the platform is a go; the host is a no-go as it stands.** Coolify does almost everything the plan needs, with
two changes to the plan. The host does not have the memory for Dawwen, which is a new owner question (O-INF-01).

1. **Memory is the blocker.** The host has 16.4 GB RAM and 8 vCPU. When measured, only **3.8 GB was available** and
   **14.5 GB of its 16 GB swap was in use**: the other projects already exceed RAM. The prod resource alone needs
   ≈ 7.7 GB (§8.1.1) and the whole plan ≈ 12 GB. D-091 (staging on demand, then the ops ladder) cannot close a gap
   this size, so the question goes to the owner (O-INF-01).
2. **`internal: true` networks do not isolate on Coolify.** Coolify connects every service of the stack to the stack's
   own network, which has a route out and to which the proxy is attached. A container placed only on an `internal`
   network still reached the internet. Egress control needs the host-firewall layer of 02 §8.1.2 item 7
   (DOCKER-USER rules, owner-run), not Compose networks.
3. **Token isolation passes.** Coolify 4.7 tokens can be limited to chosen projects, environments or resources. A
   token limited to one project got 404 on every resource of other projects (read, env read, env write, project
   write), 403 on servers, keys and teams, and 403 on creating a project. D-118's team split is not needed: one token
   per environment, each limited to its own project.

## Setup

Coolify **v4.7.13** on the host `localhost` (the server Coolify runs on). A temporary project "Dawwen spike" held one
Docker Compose service built from [`SPIKE-15/compose.template.yml`](SPIKE-15/compose.template.yml), with
[`SPIKE-15/probe.mjs`](SPIKE-15/probe.mjs) embedded as base64 (Compose resources have no build step). The probe reports
what reached its container: cgroup limits, OOM score, mounts, secrets (presence and length only), network interfaces,
DNS, egress. It also serves SSE, a header echo and an upload sink. The host name `spike15.dawwen.toctive.com` was a
DNS-only Cloudflare record. Everything was driven through the Coolify API with a token limited to the spike project
(read, write, deploy, delete; no `read:sensitive`, no `root`). The same Compose file was first run on plain Docker as a
baseline.

## Findings

| Item (02 §10.1) | Result |
|---|---|
| Proxy | **Traefik v3.6.21** (`traefik:v3.6`; 3.6.25 and 3.8.0 are available). ACME over HTTP-01. `api.insecure=false`, so port 8080 is published but serves no dashboard. The proxy page says "configuration changed, restart required": a restart briefly drops every site on the host, so it is the owner's call. |
| SSE / streams | **No buffering.** Ten events one second apart each arrived ≈ 66 ms after they were sent, which is the network round trip. First byte after 1.3 s (the first event is sent at 1 s). |
| Uploads | A 60 MB request body passed. There is no small default body limit. |
| `Host` and forwarding headers | `Host` arrives unchanged. Traefik adds `X-Forwarded-For/Host/Port/Proto/Server` and `X-Real-IP`. |
| Cloudflare | `dawwen.toctive.com` is currently **proxied** (orange cloud) and answers 503. §8.1 requires DNS-only. A DNS-only record got a Let's Encrypt certificate without help. |
| Per-service domains | Each Compose service gets its own domain and internal port (`https://host:PORT` in `urls`). Without a domain, Coolify generates one under the server's wildcard (`*.medisync-solutions.com`); set every domain explicitly. |
| `depends_on: service_completed_successfully` | **Honoured.** `migrate` (8 s) finished, then the probe started 1 s later, on every deploy. An exited one-shot is **not restarted** (`restart: "no"`); Coolify shows it as `exited`/`excluded`. |
| Pre-deployment command | Not offered for Compose services. It exists for git-based applications only, so the migration fallback is the one-shot `migrate` service (which works) plus the startup schema check. |
| Compose `profiles` | **Honoured.** The `bridge` service was never created. The API still lists it, with status `exited`. |
| `oom_score_adj`, `mem_reservation`, `pids_limit`, `mem_limit`, `cpu_shares` | **All pass through.** The container read 500, `memory.low` 64 MiB, `pids.max` 64, `memory.max` 128 MiB, `cpu.weight` 35 (= 256 shares). The host start-hook fallback is not needed. |
| `stop_grace_period` | **Honoured.** A probe that ignores SIGTERM was killed ≈ 75 s after it, as set. |
| Bind mounts | An absolute host path (`/srv/dawwen/spike`) is mounted as given, shared between services. So a LUKS volume at `/srv/dawwen/<env>` can be bind-mounted. Creating and unlocking it is host work (T0.6-19). |
| Env and secrets | Compose `${VAR}` becomes a Coolify environment variable. It can be set by API (`PATCH /services/{uuid}/envs`). Without `read:sensitive` the API returns env keys **without values**, and runtime logs are refused (403). CI tokens need neither. |
| API | Deploy is `POST /api/v1/deploy {"uuid"}` (the old `GET` returns 405). Compose updates are `PATCH /services/{uuid}` with base64 `docker_compose_raw`; domains are `urls`. Status is `GET /services/{uuid}`, per container. |
| Overlapping deploys | **Two deploys 14 s apart left the stack stopped.** Both sent SIGTERM, and neither started the new containers until a third, single deploy. The deploy workflow (T0.7-05) must hold a concurrency lock, wait for `running:healthy`, and never queue a second deploy. |
| Token isolation (pass criterion) | **Pass for reads and writes.** See point 3 above. Deploying another project's live app was not tried, because if it had worked it would have restarted that app. The CI check of 02 §9.2 must cover deploy against a dummy out-of-scope resource. |
| Team RBAC | Roles Owner, Admin, Member, with scopes per invite. **Both members have 2FA off.** An Admin can read every secret on the host, Dawwen's included. |
| Networks | Each service joins its own Compose networks **plus** the stack network that Coolify adds (with the proxy on it). `internal: true` is therefore not effective (point 2). Coolify's own containers (`coolify`, `coolify-db`, `coolify-redis`) did not resolve from the stack, so other projects are not on Dawwen's networks unless "connect to predefined network" is turned on. |
| Instance backup | Daily `pg_dump` of the Coolify database to an S3 storage ("AWS Medisync"), 7 local copies, S3 retention unlimited. There is no encryption setting. Env values are stored encrypted with Coolify's app key (verify), so a dump without that key should not reveal secrets. |
| Host | 8 vCPU AMD EPYC Genoa, 16.4 GB RAM, 16 GB swap (14.5 GB used), kernel 6.8, `/srv` filesystem 322 GB with 83 GB free, load ≈ 2.3. Coolify's own metrics are off. Point 1. |
| Other workloads | Six projects with ≈ 54 resources (Elalfi Store, Internal, Light Cargo, MediSync, Tawila, Toctive). Their per-container memory needs the host audit (T0.6-13). |

Not covered here: GlitchTip's footprint (T0.8-16), XFS project quotas and the LUKS volume (host shell, T0.6-13 and
T0.6-19), and memory measured over a week (T0.6-13).

## Changes to the plan

- 00-decisions: new open question **O-INF-01** (host memory).
- 02 §8.1.2 item 7: the host-firewall layer is required, because Compose `internal` networks are not isolated on Coolify.
- 02 §9.2 and D-118: use one token per environment limited to its own project. A separate team is not needed.
- T0.7-05: add a deploy lock and a wait for `running:healthy`.
- T0.6-03: switch `dawwen.toctive.com` to DNS-only.

## Clean-up

After the spike, the probe service, the "Dawwen spike" project, its API token and the `spike15.dawwen.toctive.com`
record are deleted. `/srv/dawwen/spike` (two small marker files) stays on the host until the owner removes it.
