# Runbook: invalidated PowerSync slot

PowerSync reads the changes of Postgres through a logical replication slot. A slot that nobody reads holds WAL on the
encrypted volume; once it holds more than `max_slot_wal_keep_size` (15 GB), Postgres invalidates it so the disk does
not fill ([02-architecture](../plan/02-architecture.md) §3.3, `infra/postgres/image/common.conf`). The alert
[PowerSyncSlot](alerts.md#powersyncslot) fires earlier, at 2 GiB or 30 minutes without a reader.

> **Not yet verified on the server.** SPIKE-02 tried invalidation and recovery on a local stack; no environment runs
> yet (O-INF-01).

Nothing is lost: Postgres has every row. Devices see a pause in sync, then sync again from a new copy; changes they
made meanwhile stay in their upload queues.

## Look

```sh
UUID=<uuid-of-the-resource>
c() { docker ps -aq --filter "label=com.docker.compose.project=$UUID" --filter "label=com.docker.compose.service=$1"; }
docker exec "$(c postgres)" psql -U postgres -d dawwen -c \
  "SELECT slot_name, active, wal_status, pg_size_pretty(pg_wal_lsn_diff(pg_current_wal_lsn(), restart_lsn)) AS held
   FROM pg_replication_slots;"
```

- `active = f` and `wal_status = reserved` or `extended`: PowerSync is not reading. Go to step 1.
- `wal_status = unreserved`: close to the limit. Step 1, at once.
- `wal_status = lost`: invalidated. Step 2.

## Steps

1. **Is `powersync` running and healthy?** Coolify, or `docker ps --filter "id=$(c powersync)"`. Its log names the
   reason it stopped reading (usually its storage database, memory, or the source role's password). Start it: it
   reads the slot again and the held WAL is released.
2. **Invalidated (`lost`).** Start or restart `powersync`: it notices, replaces the slot and copies everything again
   (SPIKE-02). Watch its log until replication runs.
3. **If it does not recover,** reset it by hand:

   ```sh
   docker stop "$(c powersync)" "$(c powersync-compact)"
   docker exec -i "$(c postgres)" psql -U postgres -d dawwen -v ON_ERROR_STOP=1 <<'SQL'
   SELECT pg_drop_replication_slot(slot_name) FROM pg_replication_slots WHERE NOT active;
   DROP DATABASE IF EXISTS powersync_storage WITH (FORCE);
   SQL
   docker exec "$(c postgres)" dawwen-roles      # creates powersync_storage again
   docker start "$(c powersync)" "$(c powersync-compact)"
   ```

4. **Check:** the slot is `active` again with little WAL held, a phone syncs a new row within seconds, and the disk
   ([disk-full.md](disk-full.md)) went down.
5. Find why it stopped reading, and note it in `docs/ops/incidents/`.
