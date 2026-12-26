# The Coolify host

What Dawwen needs from the server that Coolify runs on, and what the owner does there by hand. Nothing here is run by
CI, and nothing in the repository logs into the server (D-009). The audit of the host (version, proxy, memory, firewall,
upgrades; T0.6-13) adds its results here, without secrets.

## Container limits

SPIKE-15 checked that Coolify passes `oom_score_adj`, `mem_reservation`, `pids_limit`, `mem_limit` and `cpu_shares` of the
Compose file to the containers unchanged. The start hook that 02-architecture §8.1.1 keeps as a fallback for the OOM
score of Postgres is therefore not needed. Check again after a major upgrade of Coolify:

```sh
docker inspect --format '{{.HostConfig.OomScoreAdj}} {{.HostConfig.PidsLimit}} {{.HostConfig.MemoryReservation}}' <container>
```

## Encrypted data volume

Dawwen's data (Postgres, the object store, the WAL spool of pgBackRest and the media spool) lives on a LUKS2 volume
mounted at `/srv/dawwen/<env>` (02 §9.1, T0.6-19). `infra/host/dawwen-luks.sh` makes and opens it, as root on the
server:

```sh
OBJECTS_QUOTA=20G dawwen-luks.sh create prod 60G   # or: create staging 10G; a third argument names a block device
dawwen-luks.sh open prod                           # after a reboot (luks-unlock.md)
dawwen-luks.sh close prod                          # the stack stopped
dawwen-luks.sh status prod                         # exit 0 only when unlocked and mounted
```

`create` asks for a new passphrase twice; it goes into the password manager as `Dawwen <env>: LUKS` and nowhere on the
server, so the volume stays locked after a reboot. Without a block device the volume is a file container,
`/var/lib/dawwen/<env>.luks`. The script also:

- copies a `/srv/dawwen/<env>` that already holds data onto the volume, owners and modes kept, and moves the plain
  directory aside as `/srv/dawwen/<env>.plain-<time>`. It refuses while a running container uses the directory: stop
  the stack in Coolify first. Delete the plain copy once the stack runs from the volume; its blocks stay readable on
  the host's disk until they are overwritten.
- builds the data directories below, so the services find their owners (they cannot change them themselves,
  docs/infra.md#hardening).
- sets ext4 project quotas so one directory cannot fill the volume (02 §8.1, §8.2): `OBJECTS_QUOTA` for `objects/`
  (required), `WAL_SPOOL_QUOTA` for `pgbackrest-spool/` and `MEDIA_SPOOL_QUOTA` for `media-spool/` (10G each by
  default). Root ignores them; the services do not run as root. `status` shows the use of each.
- keeps a backup of the LUKS header in `/root/dawwen-<env>-luks-header.img`. Copy it off the server
  ([luks-unlock.md](luks-unlock.md#if-it-does-not-open)), then `shred -u` it.

**The start guard** (F0.6 AC 6): the empty mount point gets the immutable flag, so while the volume is locked nobody,
Docker and Coolify included, can create a directory in it. Every stateful bind mount of the Compose file has
`create_host_path: false`, so `postgres`, `objectstore`, `worker` and the sandboxes fail to start instead of writing
plain files onto the host's disk. `status` says whether a locked root is guarded.

The script was tested in a privileged container with loop devices (create with and without existing data, a create
that fails half-way and undoes itself, the quota against a non-root writer, close, the guard, open, a wrong
passphrase). It has not run on the server yet.

### Data directories

What `create` builds, for reference:

| Directory | Owner | Mode | Used by |
|---|---|---|---|
| `postgres`, `pgbackrest-spool` | 999:999 | 0700 | `postgres` |
| `objects/meta`, `objects/data` | 1000:1000 | 0700 | `objectstore` |
| `media-spool/{short,long}/in` | 65532:65532 | 0750 | `worker` writes, the sandboxes read through the group |
| `media-spool/{short,long}/out` | 65533:65532 | 2770 | the sandboxes write, `worker` reads |

The media spool is one-way (docs/sandbox.md). With a spool of mode 0700 the sandboxes stop at start with
`EACCES ... scandir '/spool/in'` (staging, 2026-12-26).

Before the volume existed, staging's plain directories were made once in a throwaway Coolify resource (a `busybox`
service as root with `/srv/dawwen:/host` mounted and `restart: "no"`, deleted afterwards). `create` takes them along.

## Egress firewall

On Coolify every service also joins a network that reaches the internet, so the Compose networks do not keep `api` and
`worker` behind `egress-proxy` (SPIKE-15, 02 §8.1.2 item 7). `infra/host/dawwen-egress-firewall.sh` does, in Docker's
`DOCKER-USER` chain: every container of the stack may reach private addresses, which are the other services, and nothing
else; `egress-proxy` may go out and applies the allow-list itself. Not link-local addresses, so no container reaches a
provider's metadata service.

The rules fail closed. The networks of the stack (its Compose networks and the one Coolify names after the resource)
are closed as whole subnets, and only the address of `egress-proxy` is let out, so a container a deploy creates there
cannot reach the internet before any rule names it; at worst `egress-proxy` is cut off until the rules catch up.
Containers of other projects that Coolify attaches to the stack network, such as its proxy, keep their own way out. A
shared network the stack also joins (Coolify's `coolify`, with "connect to predefined network" on) can only be closed
address by address. A systemd service therefore watches Docker's events and applies the rules again whenever a
container starts or joins a network, a fraction of a second later. The rules are IPv4; the script refuses a stack
network with IPv6. Postgres, the object store and pgBackRest get the B2 endpoint when backups start (T0.6-06).

Set up, as root on the server, for each environment (`prod`, `staging`):

```sh
install -m 0755 infra/host/dawwen-egress-firewall.sh /usr/local/sbin/
install -m 0644 'infra/host/dawwen-egress-firewall@.service' /etc/systemd/system/
install -d /etc/dawwen
# The uuid of the Coolify resource: the label com.docker.compose.project of its containers.
echo 'PROJECT=<uuid>' > /etc/dawwen/egress-prod.env
systemctl daemon-reload
systemctl enable --now dawwen-egress-firewall@prod.service
```

Then check it: `worker` and `api` must fail to reach the internet on their own and succeed through the proxy.

```sh
dawwen-egress-firewall.sh verify <uuid>
```

To take the rules away: `systemctl disable --now dawwen-egress-firewall@prod.service` and
`dawwen-egress-firewall.sh remove prod`.

Nobody has run this on the server yet. The rules were tried in a container with its own network namespace and a
stand-in for `docker`.

## Staging

Staging runs on the shared host since 2026-12-26 (T0.6-09) with plain data directories and no egress rules. As root on
the server, once; the Coolify resource of staging is `hyzojuli544dgjuj9dqohqtx` (its compose project):

```sh
# The scripts, from the commit you reviewed.
ref=main
base="https://raw.githubusercontent.com/toctive-com/dawwen/$ref/infra/host"
curl -fsSL -o /usr/local/sbin/dawwen-luks.sh "$base/dawwen-luks.sh"
curl -fsSL -o /usr/local/sbin/dawwen-egress-firewall.sh "$base/dawwen-egress-firewall.sh"
curl -fsSL -o /etc/systemd/system/dawwen-egress-firewall@.service "$base/dawwen-egress-firewall@.service"
chmod 0755 /usr/local/sbin/dawwen-luks.sh /usr/local/sbin/dawwen-egress-firewall.sh
apt-get install -y cryptsetup quota

# 1. The encrypted volume. Stop the stack first (Coolify → dawwen-staging → Stop), then:
df -h /var/lib                      # room for the container and 2G
OBJECTS_QUOTA=3G WAL_SPOOL_QUOTA=1G MEDIA_SPOOL_QUOTA=2G dawwen-luks.sh create staging 10G
# Start the stack in Coolify; when it is healthy: rm -rf /srv/dawwen/staging.plain-*

# 2. The egress firewall.
install -d /etc/dawwen
echo 'PROJECT=hyzojuli544dgjuj9dqohqtx' > /etc/dawwen/egress-staging.env
systemctl daemon-reload
systemctl enable --now dawwen-egress-firewall@staging.service
dawwen-egress-firewall.sh verify hyzojuli544dgjuj9dqohqtx
```

`verify` must print "(right)" four times. If a service misbehaves afterwards, `journalctl -k | grep dawwen-egress-drop`
shows what the rules dropped; `systemctl disable --now dawwen-egress-firewall@staging.service` and
`dawwen-egress-firewall.sh remove staging` take them away.
