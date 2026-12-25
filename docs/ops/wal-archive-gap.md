# Runbook: WAL archive gap (forced full backup)

Postgres pushes each WAL segment to the backup repository in B2. When B2 cannot be reached (an outage, an expired or
rotated key, a wrong bucket scope) the segments wait in a spool. At 8 GB pgBackRest drops them and tells Postgres they
are archived, so Postgres and capture keep running: availability first (D-111,
[02-architecture](../plan/02-architecture.md) §8.2, `infra/postgres/image/pgbackrest.conf`). From that moment the
backups have a **gap**: no point inside it can be restored, and the backup chain cannot continue across it.

> **Not yet verified on the server, and partly not built.** The repository, the `pgbackrest` service and the alerts that
> read it come with T0.6-06; until then `archive-push` has no repository and every segment counts as archived. The
> chaos test of the gap is T0.6-14 (M1).

## Alerts on the way

| Alert | Means |
|---|---|
| [WalArchive](alerts.md#walarchive) | A push failed, or nothing was archived for 15 minutes |
| [ArchiveQueue](alerts.md#archivequeue) | The spool is at 25 % (warning) or 50 % (critical) of 8 GB |
| [WalArchivingPaused](alerts.md#walarchivingpaused) | The spool hit 8 GB: WAL is being dropped. The gap has begun |
| [B2KeyExpiring](alerts.md#b2keyexpiring) | Prevents the most common cause |

## Steps

1. **Note when the gap began:** the time of the WalArchivingPaused alert. Open `docs/ops/incidents/<date>.md`.
2. **Fix the cause.** Usually the B2 key: rotate it as [secrets.md](secrets.md) says, set it in Coolify, deploy.
   Otherwise B2's status page, or the bucket and its key scope.
3. **Check the repository works again:**

   ```sh
   UUID=<uuid-of-the-resource>
   c() { docker ps -aq --filter "label=com.docker.compose.project=$UUID" --filter "label=com.docker.compose.service=$1"; }
   docker exec "$(c pgbackrest)" pgbackrest --stanza=dawwen check
   ```

   `check` forces a WAL switch and waits for it to be archived; it fails while B2 still fails.

## After the gap

4. **Force a new full backup at once.** A differential or incremental backup would build on a chain that has a hole:

   ```sh
   docker exec "$(c pgbackrest)" pgbackrest --stanza=dawwen --type=full backup
   docker exec "$(c pgbackrest)" pgbackrest --stanza=dawwen check
   docker exec "$(c pgbackrest)" pgbackrest --stanza=dawwen info     # the new full is listed, with its time
   ```

   The archive-recovery check of T0.6-06 starts this full by itself once archiving works again; run it by hand when it
   did not.
5. **Write down the gap** in the incident note: from the alert time to the end of the new full backup. Restores can
   reach any point before the gap (from the backups before it) and any point after the new full, nothing in between.
   During the gap the RPO was the last archived segment before it.
6. The [BackupTooOld](alerts.md#backuptooold) and WalArchivingPaused alerts clear by themselves once the full backup
   finishes.

## A restore target inside the gap

It cannot be reached: the WAL was never archived. pgBackRest does not check this, and its `restore` succeeds; Postgres
then replays up to the gap and stops with `FATAL: recovery ended before configured recovery target was reached`.
Restore again with `--delta` and a reachable target: the last point before the gap, or a point after the new full
([restore.md](restore.md)). Write down what the choice loses.
