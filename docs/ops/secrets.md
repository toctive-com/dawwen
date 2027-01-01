# Runbook: server secrets

How the secrets of staging and production are made, set, kept, rotated and checked
([02-architecture](../plan/02-architecture.md) §8.2 and §8.4, T0.6-08). The secrets that the API stores for tenants,
and `pnpm secrets:rotate`, are in [docs/secrets.md](../secrets.md).

Rules that hold for every step below:

- A value never goes into the repository, an issue, a pull request, a chat, a commit message, a resource definition in
  `infra/coolify/` or a log. The repository is public, and ciphertext is no exception.
- The canonical copy of each value is in the owner's password manager. Coolify holds the working copy of server
  secrets, GitHub the working copy of CI credentials.
- Type or paste a value only into the password manager, the Coolify UI, or a command that reads it from standard input
  (`read -rs`, `gh secret set` without `--body`). Never as a command argument: it would stay in the history of the shell
  and in the process list.
- CI never logs into the host, so there is no SSH key to keep.

## What exists

| Secret | Where it works | Made by | Escrow |
|---|---|---|---|
| Compose secrets: the passwords of the database roles, the PowerSync and object-store tokens | Coolify, on the resource of each environment | [Generate](#generate) | Password manager only: they can be replaced |
| `DAWWEN_MASTER_KEY` (every version still referenced) | Coolify, `api` (optional in Compose: without it speech-provider keys can be neither stored nor tested, T0.9-09); later the other services that open stored secrets | `openssl rand -base64 32` ([docs/secrets.md](../secrets.md)) | [Two off-server copies](#escrow) |
| pgBackRest repository passphrase, `OBJECT_REPLICA_KEY`, read key of the erasure ledger | Coolify (from T0.6-06) | [Generate](#generate) | [Two off-server copies](#escrow) |
| JWT signing key (`JWT_SIGNING_KEY_PEM`; its public half in `JWT_PUBLIC_KEYS`, its id in `JWT_SIGNING_KID`) | Coolify, `api` only | Its own runbook (02 §8.4) | **Never**: losing it costs one rotation |
| `AUTH_HASH_KEY` | Coolify, `api`; the owner's computer for `pnpm dawwen admin:invite` | [Generate](#generate) | Password manager only: a new key makes older hashes of the security trail unmatched, nothing more |
| `OPENROUTER_API_KEY` | Coolify, `api` (optional: without it "Try this model" in Settings answers 503, T0.9-08) | OpenRouter, one key per environment with a credit limit | Password manager only: a new one is made in OpenRouter |
| `RESEND_API_KEY` | Coolify, `api` (sign-in mails) and `worker` (alerts) | Resend, one key per environment, sending only | Password manager only: a new one is made in Resend |
| `ALERT_EMAIL` (not a secret, but personal data, so kept out of the repository) | Coolify, `worker` | The operator's address | Not needed |
| `COOLIFY_API_TOKEN` | GitHub environment secret of `staging` and of `production` | [Coolify](#coolify-api-tokens) | Password manager only: a new one is made in Coolify |
| Other CI credentials (GHCR, EAS, Cloudflare, GlitchTip) | GitHub environment secrets, as their tasks add them | The provider | Password manager only |

[`infra/coolify/env.schema`](../../infra/coolify/env.schema) lists every variable that Coolify sets, by service, and
says which ones are secret. It is generated from the Compose file by `pnpm env:example`, and CI fails when it is behind,
so setting up an environment, or restoring to a new server, starts from that list.

## Generate

Each environment gets its own values; staging never shares one with production. Make every value on the owner's
computer, straight into the password manager entry of the environment (`Dawwen prod: DB_APP_PASSWORD`).

| Variable | Command | Why this form |
|---|---|---|
| `POSTGRES_PASSWORD`, `DB_*_PASSWORD`, `POWERSYNC_DB_PASSWORD`, `POWERSYNC_STORAGE_DB_PASSWORD` | `openssl rand -hex 32` | They are put into connection URLs, where `/`, `+` and `=` of base64 break the address |
| `GARAGE_RPC_SECRET` | `openssl rand -hex 32` | Garage wants exactly 64 hex digits |
| `POWERSYNC_ADMIN_TOKEN`, `GARAGE_ADMIN_TOKEN`, `GARAGE_METRICS_TOKEN` | `openssl rand -hex 32` | One form for all, so none is mistaken for another kind |
| `DAWWEN_MASTER_KEY` | `openssl rand -base64 32`, as `<version>:<key>` | 32 bytes for AES-256 ([docs/secrets.md](../secrets.md)) |
| `AUTH_HASH_KEY` | `openssl rand -base64 32` | The API wants base64 of 32 bytes or more |
| `JWT_SIGNING_KEY_PEM`, `JWT_SIGNING_KID`, `JWT_PUBLIC_KEYS` | `openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048`, then the kid and the public JWK as 02 §8.4 says | RS256, the size the API makes in development; PKCS#8 PEM on one line, with `\n` for the line breaks. The rotation runbook is T0.6-08's |

To copy a value to the clipboard without showing it, on macOS: `openssl rand -hex 32 | tr -d '\n' | pbcopy`; on Linux
with Wayland: `| wl-copy`.

## Set them in Coolify

Owner steps; nothing in CI does this.

1. Open the resource of the environment (`dawwen-prod` or `dawwen-staging`), Environment Variables.
2. For every name of `env.schema` marked `secret`: add the variable, paste the value from the password manager, and
   mark it as a secret (locked), so the UI does not show it again.
3. The `plain` variables come from `infra/coolify/<resource>.json` and the deploy (`pnpm coolify:render`), the
   `generated` ones from `pnpm compose:env` ([docs/infra.md](../infra.md#variables)). Do not type them by hand.
4. Deploy. A service with a missing `required` variable does not start, and Compose names the variable.
5. On a new database, `dawwen-roles` sets the role passwords when the data directory is created
   ([docs/infra.md](../infra.md#postgres)).

## Rotate

Rotate a secret when someone who should not have it might have seen it (at once), when a person or a computer that held
it leaves, and otherwise once a year. Coolify API tokens are rotated every three months and after every Coolify upgrade.
Write the date of each rotation in the password manager entry.

### Passwords of the database roles

1. Make a new value and save it in the password manager as the next version; keep the old one until step 5.
2. Change it in Coolify and redeploy. Postgres keeps its old password until step 3, so the services that use the new
   one fail to connect for a moment.
3. On the server, in the resource's directory: `docker compose exec postgres dawwen-roles`. It sets the passwords from
   the variables the container now has, and changes nothing else.
4. Restart the services that use the role (`api`, `worker`, `migrate`, `powersync`), and check `/healthz` and a sync.
5. Delete the old version from the password manager.

For `POSTGRES_PASSWORD`, which nothing uses over the network, step 4 is not needed.

### Tokens of PowerSync and the object store

Change the value in Coolify and redeploy: the services read them only at start. For `GARAGE_RPC_SECRET`, every Garage
node must get the same value in the same deploy.

### The master key and the backup keys

The master key has its own procedure with `pnpm secrets:rotate` ([docs/secrets.md](../secrets.md#change-it)). For it
and for the pgBackRest passphrase, the replica key and the ledger read key, update **both** escrow copies before the old
value is removed anywhere, and remove an old value only when no backup that needs it is left (02 §8.2).

### Coolify API tokens

There is one token per environment, limited to its own project, with read, write and deploy, and **without**
`read:sensitive` and `root` (SPIKE-15). The `staging` token must get 403 or 404 from every production resource.

1. In Coolify, Keys & Tokens: create a token named `github-<environment>-<YYYYMM>`, limited to the project of the
   environment, with the permissions above. Coolify shows it once: copy it into the password manager.
2. Replace the GitHub secret without putting the token in the history of the shell:

   ```sh
   gh secret set COOLIFY_API_TOKEN --env staging   # paste the token, then Enter and Ctrl-D
   ```

3. Run the workflow that uses it (the staging deploy) and check that it passes. A staging token that is accepted by a
   production resource is a scope mistake: delete it and start again.
4. Revoke the old token in Coolify, and delete it from the password manager.

If a token leaked, revoke it **first** (step 4), then make the new one; deploys fail until step 2 is done, which is
the safe failure.

## Escrow

`DAWWEN_MASTER_KEY` (every version that stored rows or backups still need), the pgBackRest repository passphrase,
`OBJECT_REPLICA_KEY` and the read key of the erasure ledger are kept in **two places off the server**, because without
them a backup cannot be restored:

1. **The owner's password manager**, the canonical copy.
2. **A second, offline copy in another physical place**: a hardware-encrypted USB stick, or a printed sheet in a sealed
   envelope. It is updated whenever a key is added or rotated, in the same session as the password manager.

No escrowed key is a GitHub secret, a CI variable or a file on any runner; the restore drill asks for them
interactively ([02-architecture](../plan/02-architecture.md) §8.2). The JWT signing key and the bridge state key are
never escrowed. When the monthly restore drill runs, it reads the keys from the password manager; once a quarter, also
check that the offline copy opens and matches.

## What CI checks

- `pnpm check:workflows` (in `pnpm check`): no workflow or composite action puts a secret inside `run:` instead of
  `env:`, prints a variable that holds one, prints every variable, or traces its commands (`set -x`) while it holds one.
  Pass a secret only through `env:` to the one step that needs it. In a composite action every input counts as a
  secret, because a caller may pass one: use it through `env:` too.
- `pnpm check:env`: `infra/coolify/env.schema` and the `.env.example` files match the schemas.
- `pnpm check:secrets` and the pre-commit hook: gitleaks over the whole history ([CONTRIBUTING.md](../../CONTRIBUTING.md)).

## If a secret leaked

1. Rotate it as above, revoking first where the provider allows it.
2. If it was the master key, also replace the secrets it protected at their providers ([docs/secrets.md](../secrets.md)).
3. If it reached the repository: rotating is the fix. Rewriting history does not remove a value from forks and caches.
4. Write down what leaked, when, how, and what was rotated, in the private notes of the owner, not in an issue.
