# Operations

Runbooks for the server of Dawwen: the owner runs them, from their own computer, the Coolify dashboard or a shell on
the host. CI never logs into the host (D-009). The architecture behind them is
[02-architecture](../plan/02-architecture.md) §8 and §9; the stack itself is described in [docs/infra.md](../infra.md).

No environment runs yet: where to host Dawwen is an open question of the owner (O-INF-01, on hold). Every runbook says
at its top what has not been tried on a server.

## Release and change

| Runbook | When |
|---|---|
| [Deploy and roll back](deploy.md) | A new version of the server stack; a bad one |
| [Releases](../release.md) | Mobile (store builds and over the air), web, desktop |
| [Upgrade Coolify](coolify-upgrade.md) | Before and after a Coolify upgrade |
| [Secrets](secrets.md) | Make, set, rotate and escrow the secrets of an environment |
| [Create the owner's account](owner-bootstrap.md) | Once per environment |

## Incidents

| Runbook | When |
|---|---|
| [Metric alerts](alerts.md) | Any alert of `infra/alerts/*.rules.yaml`; one section each |
| [Security alerts](security-alerts.md) | An email or push about a security event |
| [Restore](restore.md) | Data damaged or lost; a new server; the monthly drill |
| [Disk full](disk-full.md) | The encrypted volume or the host disk fills up |
| [Certificate failure](certificate.md) | A certificate does not renew |
| [Unlock the encrypted volume](luks-unlock.md) | After a reboot of the host |
| [Invalidated PowerSync slot](powersync-slot.md) | Sync stopped; WAL held by the slot |
| [WAL archive gap](wal-archive-gap.md) | B2 failed long enough for archiving to pause; the forced full backup |

## Reference

| Page | What |
|---|---|
| [The Coolify host](host.md) | Container limits, data directories, egress firewall |
| [Observability](observability.md) | Where logs, metrics, traces and alerts go |
| [Name check](trademark-check.md) | The trademark search for the name |

Write what happened in an incident into `docs/ops/incidents/<date>.md`: times, decisions, what was lost. No personal
data and no secret: the repository is public.
