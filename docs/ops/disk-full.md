# Runbook: disk full

The encrypted volume of an environment (`/srv/dawwen/<env>`) or the disk of the host is full, or close to it
([02-architecture](../plan/02-architecture.md) §8.1, §8.2; alert [DiskAlmostFull](alerts.md#diskalmostfull) at 80 %).

> **Not yet verified on the server.** The volume, its size and the quotas come with T0.6-19 and T0.6-13 (on hold with
> O-INF-01). The limits below are those of the plan.

## What fills the volume, and what stops it

| Directory | Grows with | Its own limit |
|---|---|---|
| `postgres/pg_wal` | Writes; WAL held by the PowerSync slot | `max_wal_size` 2 GB plus `max_slot_wal_keep_size` 15 GB: a slot that holds more is invalidated ([powersync-slot.md](powersync-slot.md)) |
| `pgbackrest-spool` | WAL waiting for B2 | 10 GB quota; at 8 GB pgBackRest drops WAL ([wal-archive-gap.md](wal-archive-gap.md)) |
| `objects/` | Audio, attachments, exports | The quota of the object store (§8.1) |
| `media-spool/` | Files waiting for the sandbox | Small; jobs clear their files |
| `postgres` (the rest) | Rows | None |

Availability comes first (D-111): the plan gives up backups, then the sync slot, then new uploads, before it lets
Postgres stop. At 90 % the PowerSync slot goes first, then uploads are refused with 503 (§8.2 step 4). Phones keep their
recordings and retry (F1.2).

## Steps

1. **Where:** on the host, `df -h /srv/dawwen/<env> /` and `du -xsh /srv/dawwen/<env>/* | sort -h`.
2. **The usual causes, in this order:**
   - The archive queue grew because B2 fails: [ArchiveQueue](alerts.md#archivequeue). Fix B2, and the spool drains.
   - The PowerSync slot holds WAL: [powersync-slot.md](powersync-slot.md).
   - Captures that failed to process keep their audio (§9.4.1). Look at the dead-letter jobs
     ([DeadLetterJob](alerts.md#deadletterjob)).
   - The host disk, not the volume: Docker images and build cache of other projects. `docker system df`; prune only what
     belongs to no running container (`docker image prune`), never volumes of other projects.
3. **Never delete files by hand** under `postgres/`, `pgbackrest-spool/` or `objects/`: Postgres does not survive a
   missing WAL file, and a deleted object stays in the rows that point to it.
4. **Still full:** grow the volume (T0.6-19 says how for its kind: an attached block volume grows in the provider's
   console, then `cryptsetup resize` and the file system; a LUKS file container needs a larger file). This costs money
   or touches the host: the owner decides.
5. Afterwards: a [new full backup](wal-archive-gap.md#after-the-gap) if archiving paused, and a note in
   `docs/ops/incidents/`.
