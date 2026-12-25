# Runbook: deploy and roll back through the Coolify API

How a version of the server stack reaches staging or production, and how it goes back
([02-architecture](../plan/02-architecture.md) §8.5, D-009, D-023). The deploy workflow (T0.7-05) will run these same
calls; until it exists, and whenever it fails, the owner runs them by hand from their own computer. Mobile and desktop
releases never go through Coolify: [docs/release.md](../release.md).

> **Not yet verified on the server.** No Dawwen environment exists yet: the host is on hold (O-INF-01). The endpoints
> come from SPIKE-15, which ran them against a test resource on Coolify v4.7.13. The exact request bodies of the
> `envs` call, the shape of the status response and the directory of the resource on the host are marked _(verify)_;
> correct this page on the first real deploy.

## Rules

- **One deploy at a time per environment.** In SPIKE-15 two deploys 14 s apart left the whole stack stopped: both sent
  SIGTERM, and neither started the new containers. Never send a deploy while another one runs, never queue one, and
  wait until every service is `running:healthy` (or `exited` for `migrate`) before the next call.
- **Migrations only add** (T0.7-06), so the previous image runs on the new schema. A rollback is the previous image,
  not a database restore. A point-in-time restore to the `deploy-<sha>` restore point is the last resort
  ([restore.md](restore.md)).
- **The token** is the environment's own (`github-<environment>-<YYYYMM>`, limited to its project, without
  `read:sensitive`; [secrets.md](secrets.md#coolify-api-tokens)). It never goes into a command argument, a file or a
  chat.
- **Staging first.** A version reaches production only after it passed on staging.

## Set up the shell

On the owner's computer, in bash, with `curl` and `jq`. The token comes from the password manager through standard input, and
`printf` is a shell builtin, so it appears neither in the history nor in the process list:

```sh
read -rs COOLIFY_API_TOKEN                  # paste the token of the environment, then Enter
COOLIFY_URL=https://<coolify-host>          # the address of the Coolify dashboard
UUID=<uuid-of-the-resource>                 # Coolify: the resource, its URL ends with it

coolify() { # coolify <METHOD> <path> [json body]
  printf 'header = "Authorization: Bearer %s"\n' "$COOLIFY_API_TOKEN" |
    curl --fail-with-body --silent --show-error --config - \
      --request "$1" --header 'Content-Type: application/json' \
      ${3:+--data "$3"} "$COOLIFY_URL/api/v1$2"
}

# Every container of the resource and its status, such as running:healthy (verify the shape of the response).
status() {
  coolify GET "/services/$UUID" |
    jq -r '[.. | objects | select(has("status") and has("name")) | "\(.name)\t\(.status)"] | unique[]'
}
```

Check the token first: `coolify GET "/services/$UUID" >/dev/null && echo ok`. A `404` means the token belongs to the
other environment, which is the scope working as it should.

## Deploy a version

1. **The images exist.** `images.yml` passed on the commit, and GHCR has `dawwen-api`, `dawwen-worker`,
   `dawwen-sandbox` and `dawwen-web` tagged with its **full** 40-character sha. `images.yml` pushes no other tag: a short sha passes the format check of
   `DAWWEN_IMAGE_TAG` but the pull fails.
2. **Nothing else is deploying.** `status` lists every service `running:healthy`, `migrate` as `exited`, and
   `whatsapp-bridge` absent or `exited` unless the bridge is on _(verify which: SPIKE-15 saw a disabled profile
   listed as `exited`)_. If a deploy is still running, wait; if one hangs, see
   [A deploy left the stack stopped](#a-deploy-left-the-stack-stopped).
3. **Write down the version that runs now**, for the rollback: Coolify → the resource → Environment Variables →
   `DAWWEN_IMAGE_TAG`. It is not a secret.
4. **If the Compose file or the resource definition changed** (`infra/compose/`, `infra/coolify/`, the files that
   `pnpm compose:env` encodes), send them first. From a checkout of the commit:

   ```sh
   pnpm --silent coolify:render dawwen-prod > /tmp/render.json      # or dawwen-staging
   coolify PATCH "/services/$UUID" "$(jq -c '{docker_compose_raw: (.compose | @base64), urls}' /tmp/render.json)"
   jq -c '.env | to_entries[] | {key, value}' /tmp/render.json | while read -r body; do
     coolify PATCH "/services/$UUID/envs" "$body"                     # (verify) the body of the envs call
   done
   jq -r '.secrets[], .owner[]' /tmp/render.json   # must all be set already: compare with Environment Variables
   rm /tmp/render.json
   ```

   The render holds no secret: secrets stay `${VAR}` and are set in Coolify ([secrets.md](secrets.md)). `owner` lists
   the required variables that are not secret but that only the owner sets: the public JWT keys and their kid, which
   change with the signing key. A secret that
   `env.schema` lists but Coolify lacks makes the service fail with a message that names it.

5. **Set the version and deploy:**

   ```sh
   coolify PATCH "/services/$UUID/envs" '{"key":"DAWWEN_IMAGE_TAG","value":"<full-sha>"}'   # (verify) the body
   coolify POST /deploy "{\"uuid\":\"$UUID\"}"
   ```

   `POST /api/v1/deploy` with the uuid is the call SPIKE-15 verified; the old `GET /deploy` answers 405.

6. **Wait for `running:healthy`.** Check every 10 seconds for up to 10 minutes, and send nothing else meanwhile:

   ```sh
   for _ in $(seq 60); do status; echo; sleep 10; done
   ```

   `migrate` runs first and exits; `api`, `worker` and `powersync` start only after it succeeded. In production
   `migrate` first writes the restore point `deploy-<sha>` and waits up to 120 s until it is archived; on a timeout it
   fails, no container is replaced, and the previous version keeps serving (02 §8.2, F0.7 AC 14). _This step of
   `migrate` comes with T0.7-05 and needs the backup repository of T0.6-06._

7. **Health gate.** `curl -fsS https://api.<host>/healthz` answers 200, the web app opens, and a phone syncs. The
   automated gate of T0.7-05 also checks, on the synthetic tenant with the probe credential: a sync token, one upload
   round trip and a presigned object PUT and GET. Until it exists, do these by hand on staging.
8. **Something failed?** [Roll back](#roll-back) at once, then look for the cause.

## Roll back

The same calls with the version written down in step 3:

```sh
coolify PATCH "/services/$UUID/envs" '{"key":"DAWWEN_IMAGE_TAG","value":"<previous-full-sha>"}'   # (verify) the body
coolify POST /deploy "{\"uuid\":\"$UUID\"}"
```

Then wait and check as in steps 6 and 7. If the Compose file changed in the failed version, render and send the
previous commit's files first (step 4).

- The previous image runs on the new schema, because migrations only add. Never undo a migration by hand.
- A version whose migration breaks data, or a data loss: [restore.md](restore.md), to the restore point
  `deploy-<sha>` of the failed deploy. This loses every write after it, so it is the owner's decision.
- Mobile apps and desktop installers are not rolled back here ([docs/release.md](../release.md)).

## A deploy left the stack stopped

The sign of two overlapping deploys (SPIKE-15): containers `exited` or missing, no deploy running.

1. Make sure no deploy runs: Coolify → the resource → Deployments.
2. Send **one** deploy (`coolify POST /deploy …`) and wait for `running:healthy` as in step 6. In SPIKE-15 a single
   deploy brought the stack back.

## Services that stay down

| What `status` shows | Look at |
|---|---|
| `migrate` `exited` with an error, nothing else replaced | Its log in Coolify. A failed migration or the restore-point timeout. Fix and deploy again; the old version still serves |
| `postgres`, `objectstore` not starting | The encrypted volume is locked or missing: [luks-unlock.md](luks-unlock.md) |
| A service `unhealthy` | Its log; for `api` also `/healthz` |
| A service restarts in a loop with `Invalid environment variables` | A variable is missing or wrong; the message names it. `infra/coolify/env.schema` lists them by service |

## Staging on demand

If the host has no room for staging all the time (D-091), staging is started for a release and stopped afterwards:
Coolify → `dawwen-staging` → Start and Stop, or the same `coolify POST /deploy` and the stop call of the API
_(verify which)_. The data stays on its volume.
