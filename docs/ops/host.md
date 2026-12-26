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

## Data directories

On the unlocked encrypted volume (02 §9.1, T0.6-19), once per environment:

```sh
root=/srv/dawwen/prod   # or /srv/dawwen/staging
install -d -o 999 -g 999 -m 0700 "$root/postgres" "$root/pgbackrest-spool"
install -d -o 1000 -g 1000 -m 0700 "$root/objects/meta" "$root/objects/data"
# The media spool is one-way (docs/sandbox.md): the worker writes in/, the sandboxes (65533, group 65532) read it
# through the group and write out/.
for lane in short long; do
  install -d -o 65532 -g 65532 -m 0750 "$root/media-spool" "$root/media-spool/$lane" "$root/media-spool/$lane/in"
  install -d -o 65533 -g 65532 -m 2770 "$root/media-spool/$lane/out"
done
```

The services run as these users and cannot change the owner themselves (docs/infra.md#hardening). With a spool of
mode 0700 the sandboxes stop at start with `EACCES ... scandir '/spool/in'` (staging, 2026-12-26). The spool needs a
quota of 10 GB (02 §8.2), for example an XFS project quota; the volume decides how (T0.6-19).

Without a shell on the host, the same commands can run once in a throwaway Coolify resource: a `busybox` service as
root with `/srv/dawwen:/host` mounted and `restart: "no"`. Staging was prepared this way on 2026-12-26; delete the
resource afterwards.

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

Nobody has run this on the server yet: production is on hold (O-INF-01). The rules were tried in a container with its
own network namespace and a stand-in for `docker`.
