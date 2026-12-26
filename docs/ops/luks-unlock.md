# Runbook: unlock the encrypted volume after a reboot

Dawwen's data (Postgres, objects, the backup spool, PowerSync's storage) lives on a LUKS volume mounted at
`/srv/dawwen/<env>` ([02-architecture](../plan/02-architecture.md) §9.1). After a reboot it is locked: the stateful
services do not start, and the external uptime checker reports Dawwen down. The owner unlocks it.

> **Not yet run on the server.** `infra/host/dawwen-luks.sh` (T0.6-19, [host.md](host.md#encrypted-data-volume))
> makes the volume, a LUKS2 file container `/var/lib/dawwen/<env>.luks` or a block device, with the mapper
> `dawwen-<env>`. It was tested in a container with loop devices; run this page on staging once the volume exists.

## Why it does not start by itself

The key is not on the server. A volume that unlocks itself at boot would protect nothing from someone who has the disk.
While the volume is locked, `/srv/dawwen/<env>` is an empty directory with the immutable flag, and every stateful bind
mount has `create_host_path: false`: `postgres`, `objectstore`, `worker` and the sandboxes fail to start instead of
writing plain files onto the host's disk (the start guard, F0.6 AC 6).

## Unlock

As root in a shell the owner opens on the host, for each environment (`prod`, `staging`):

1. **Check the state:** `dawwen-luks.sh status <env>`. "unlocked" means there is nothing to open: go to step 3.
2. **Open it:** `dawwen-luks.sh open <env>`. The passphrase comes from the password manager (`Dawwen <env>: LUKS`);
   `cryptsetup` reads it from the terminal. The script then runs `e2fsck -n`, which only reports, and mounts the
   volume only when it is clean. If it reports errors, repair (`e2fsck` without `-n`) only after a backup is known
   good ([restore.md](restore.md)), then run `open` again. The owners of the directories are those of
   [host.md](host.md#data-directories); check with `ls -ln /srv/dawwen/<env>`.
3. **Start the stack.** Coolify → the resource → Restart, or one deploy of the running version
   ([deploy.md](deploy.md)). Postgres recovers from its WAL (`start_period: 60s`); the services that depend on it
   follow.
4. **Check:** `/healthz`, the uptime checker green, a phone syncs. Write the time of the outage in
   `docs/ops/incidents/`.

## If it does not open

- Wrong passphrase: the password manager holds the one of each environment (`Dawwen prod: LUKS`). LUKS2 allows
  several key slots: add a second passphrase for escrow with `cryptsetup luksAddKey /var/lib/dawwen/<env>.luks`
  ([secrets.md](secrets.md#escrow)).
- The header is damaged: restore the header backup that `create` wrote and the owner moved off the server
  (`cryptsetup luksHeaderRestore /var/lib/dawwen/<env>.luks --header-backup-file <file>`), never on a guess.
- The disk is gone: restore onto a new volume ([restore.md](restore.md#restore-onto-a-new-server)).

## Planned reboots

Before a kernel update or a reboot from the provider, pick a time when the owner can unlock at once, and tell the
uptime checker about the maintenance so it does not page.
