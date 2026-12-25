# Runbook: restore

How to bring the database and the objects of an environment back from the backups: to a point in time on the same
server, or onto a new server ([02-architecture](../plan/02-architecture.md) §8.2; F0.6; RPO ≤ 5 min, RTO ≤ 2 h).

> **Not yet verified on the server, and partly not built.** No environment exists yet (O-INF-01, on hold). What this
> runbook needs and does not have yet:
>
> - the backup repository in B2, the `pgbackrest` service and the object replica (T0.6-06);
> - the restore drill script `tools/scripts/restore-drill.sh` (T0.6-07);
> - `ops:erasure-replay` (T0.10-19, M1): until then step 5 is a documented no-op;
> - the start guard of the encrypted volume (T0.6-19).
>
> The commands below follow pgBackRest's documented options and the order of 02 §8.2. Run them on staging, then in the
> first restore drill, and correct this page.

## Before you start

- **Decide the target.** A restore loses every write after it. The usual targets: the restore point `deploy-<sha>`
  that `migrate` wrote before a bad deploy, or a time just before the damage (UTC, as `2027-01-31 09:41:00+00`).
  Inside a [WAL archive gap](wal-archive-gap.md) no target can be reached: Postgres stops recovery with a `FATAL`, and
  the restore must be run again with a reachable target.
- **Keys from escrow.** The pgBackRest repository passphrase, `OBJECT_REPLICA_KEY` and the read key of the erasure
  ledger come from the password manager, typed in when asked. They are never stored on the server or in CI
  ([secrets.md](secrets.md#escrow)).
- **Write it down.** Open `docs/ops/incidents/<date>.md` (no personal data, no secret): the target, the times of each
  step, what was lost.
- Commands on the host run as root in a shell the owner opens. The containers of an environment carry the label
  `com.docker.compose.project=<uuid>` of the resource:

  ```sh
  UUID=<uuid-of-the-resource>
  c() { docker ps -aq --filter "label=com.docker.compose.project=$UUID" --filter "label=com.docker.compose.service=$1"; }
  ```

## The order (every restore, production or drill)

1. **Stop the clients of the data:** `api`, `worker`, `powersync` and `powersync-compact`, so nothing writes during
   the restore. `docker stop "$(c api)" "$(c worker)" "$(c powersync)" "$(c powersync-compact)"`. They stay stopped
   (`restart: unless-stopped`) until step 6. The web app shows that the server cannot be reached; phones keep working
   offline and keep their changes in their upload queues.
2. **Restore Postgres** to the target (below).
3. **Restore objects** if they were damaged too (below). A database restore alone needs none: objects that the
   restored rows do not know about are cleaned up by retention.
4. **Reset PowerSync's storage.** Its copy in the restored cluster no longer matches the WAL position, and it could
   still hold erased text. Drop it, and any replication slot the cluster brought back, then create it empty:

   ```sh
   docker exec -i "$(c postgres)" psql -U postgres -d dawwen -v ON_ERROR_STOP=1 <<'SQL'
   SELECT pg_drop_replication_slot(slot_name) FROM pg_replication_slots;
   DROP DATABASE IF EXISTS powersync_storage WITH (FORCE);
   SQL
   docker exec "$(c postgres)" dawwen-roles      # creates powersync_storage again, owned by its role
   ```

5. **Replay the erasure ledger** (02 §8.2, F0.10 AC 7). A restore brings back what was erased or purged after the
   target; the replay deletes it again, from the union of the restored table and the copy in B2, which the restore did
   not roll back. Wait for exit 0. _Until T0.10-19 (M1) this step is a no-op; the API does not check for it yet. Once
   it exists, the API refuses to open until the replay has written its marker for the restored timeline._
6. **Start in this order:** `worker`, then `powersync` (it creates its slot and copies everything again), then `api`:
   `docker start "$(c worker)"`, wait, `docker start "$(c powersync)" "$(c powersync-compact)"`, wait for healthy,
   `docker start "$(c api)"`. Or one deploy of the same version from Coolify, which starts everything in its
   dependency order ([deploy.md](deploy.md)).
7. **Check:** `/healthz`, a sign-in, a phone that syncs; the row counts of the main tables look right. Devices sync
   again from scratch; their pending commands are applied after it.
8. **A new full backup**, so the new timeline has a base: `docker exec "$(c pgbackrest)" pgbackrest --stanza=dawwen
   --type=full backup`, then `pgbackrest --stanza=dawwen check`.

## Restore Postgres to a point in time

pgBackRest restores into the data directory while Postgres is stopped. `--delta` keeps the files that already match,
which is much faster on the same server.

```sh
docker stop "$(c postgres)"
# A one-off container of the same image, with the same mounts and the repository settings (PGBACKREST_REPO1_*) of the
# pgbackrest service; the passphrase is asked for, not passed (verify how T0.6-06 provides it).
docker run --rm -it --user 999:999 \
  --volumes-from "$(c postgres)" \
  --env-file <(docker inspect "$(c pgbackrest)" --format '{{range .Config.Env}}{{println .}}{{end}}' | grep '^PGBACKREST_') \
  ghcr.io/toctive-com/dawwen-postgres:<tag-of-the-running-image> \
  pgbackrest --stanza=dawwen --delta \
    --type=name --target=deploy-<sha> \
    --target-action=promote restore
docker start "$(c postgres)"
```

- To a time instead: `--type=time --target='2027-01-31 09:41:00+00'`.
- To the end of the archive (the server died, nothing is damaged): leave out `--type` and `--target`.
- Postgres replays WAL up to the target and promotes; its log ends with `database system is ready to accept
  connections`. The log also names the point where recovery stopped; check that it is the target. A `FATAL: recovery ended before
  configured recovery target was reached` means the target lies in a gap or after the archive: restore again with
  `--delta` and an earlier target.

## Restore objects

The primary object store is Garage on the server; the replica is the client-side encrypted copy of `t/` in B2
(02 §8.2). Restore the damaged keys, or all of `t/`, from the replica with the escrowed `OBJECT_REPLICA_KEY`, through
the `crypt` remote that T0.6-06 sets up (`rclone copy <replica>:t/ <garage>:<bucket>/t/`; verify the remote names
then). Noncurrent versions in Garage and in B2 live 14 days: an object deleted or overwritten longer ago is gone by
design (§9.4.1).

## Restore onto a new server

The server is lost, or production moves (02 §8, F0.6 edge cases).

1. Install Coolify on the new host, and do [host.md](host.md): the encrypted volume (T0.6-19,
   [luks-unlock.md](luks-unlock.md)), the data directories, the egress firewall.
2. Create the project and the Docker Compose resource as T0.6-09 does, from `pnpm coolify:render`
   ([deploy.md](deploy.md), step 4), and set every secret of `infra/coolify/env.schema` from the password manager
   ([secrets.md](secrets.md#set-them-in-coolify)). Use the same role passwords as in the backup: they live in the
   restored cluster.
3. Deploy once with the version that ran before, so the containers and mounts exist. Postgres initialises an empty
   cluster; stop every service.
4. Empty the data directory (`$DAWWEN_DATA_ROOT/postgres`), then restore with the command above, without `--delta`
   and without a target. Restore the objects from the replica.
5. Steps 4 to 8 of [the order](#the-order-every-restore-production-or-drill).
6. Point DNS at the new host (DNS-only records, 02 §8.1); Coolify's proxy gets new certificates
   ([certificate.md](certificate.md)).

The clock for the RTO of 2 h starts when the owner decides to restore. Write the measured time in the incident note.

## The restore drill

Once a month the owner restores production into a scratch container and checks counts, one decrypted secret per key
version and one replica object (D-112, F0.6 AC 2). The script and its own steps come with T0.6-07; it follows the order
above.
