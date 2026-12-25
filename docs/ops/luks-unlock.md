# Runbook: unlock the encrypted volume after a reboot

Dawwen's data (Postgres, objects, the backup spool, PowerSync's storage) lives on a LUKS volume mounted at
`/srv/dawwen/<env>` ([02-architecture](../plan/02-architecture.md) §9.1). After a reboot it is locked: the stateful
services do not start, and the external uptime checker reports Dawwen down. The owner unlocks it.

> **Not yet verified on the server, and partly not built.** The volume, its kind (an attached block volume, or a LUKS
> file container) and the start guard come with T0.6-19; the host is on hold (O-INF-01). The device and mapper names
> below are placeholders. T0.6-19 replaces them with the real ones and tests this page.

## Why it does not start by itself

The key is not on the server. A volume that unlocks itself at boot would protect nothing from someone who has the disk.
The start guard of the stateful services (`postgres`, `objectstore`, `pgbackrest`) refuses to run when
`/srv/dawwen/<env>` is not on the unlocked mapper device (F0.6 AC 6), so they can never write plain files onto the
host's disk.

## Unlock

As root in a shell the owner opens on the host, for each environment (`prod`, `staging`):

1. **Check the state.** `lsblk -o NAME,TYPE,FSTYPE,MOUNTPOINT` and `findmnt /srv/dawwen/<env>`. If the mapper
   `dawwen-<env>` is listed and mounted, it is unlocked already: go to step 5.
2. **Open it.** The passphrase comes from the password manager; `cryptsetup` reads it from the terminal, not from an
   argument:

   ```sh
   cryptsetup open <device-or-file> dawwen-<env>     # a file container: cryptsetup sets up the loop device itself
   ```

3. **Check the file system** if the server went down hard: `fsck -n /dev/mapper/dawwen-<env>` reports only. Repair
   (`fsck` without `-n`) only after a backup is known good ([restore.md](restore.md)).
4. **Mount it:** `mount /dev/mapper/dawwen-<env> /srv/dawwen/<env>`. The owners of the directories are those of
   [host.md](host.md#data-directories); check with `ls -ln /srv/dawwen/<env>`.
5. **Start the stack.** Coolify → the resource → Restart, or one deploy of the running version
   ([deploy.md](deploy.md)). Postgres recovers from its WAL (`start_period: 60s`); the services that depend on it
   follow.
6. **Check:** `/healthz`, the uptime checker green, a phone syncs. Write the time of the outage in
   `docs/ops/incidents/`.

## If it does not open

- Wrong passphrase: the password manager holds the one of each environment (`Dawwen prod: LUKS`). LUKS2 allows
  several key slots; T0.6-19 adds a second passphrase in escrow ([secrets.md](secrets.md#escrow)).
- The header is damaged: restore the header backup that T0.6-19 keeps off the server
  (`cryptsetup luksHeaderRestore`), never on a guess.
- The disk is gone: restore onto a new volume ([restore.md](restore.md#restore-onto-a-new-server)).

## Planned reboots

Before a kernel update or a reboot from the provider, pick a time when the owner can unlock at once, and tell the
uptime checker about the maintenance so it does not page.
