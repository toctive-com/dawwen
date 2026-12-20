# SPIKE-02: PowerSync on our own server

**Question.** Does the self-hosted PowerSync service work the way the plan needs: sync per user and per tenant, rows that
leave the device with age, our own sign-in keys, recovery after a lost slot, lost storage or a restored database? Is its
licence acceptable?

**Result: go, with these changes to the plan.**

1. **The licence is no longer an issue.** Since [1.28.0 (3 November
   2026)](https://github.com/powersync-ja/powersync-service/releases/tag/v1.28.0) the service is Apache-2.0, not FSL. Use
   1.31.1, tested here, or later.
2. **Without `BYPASSRLS` or a policy for its role, PowerSync syncs an empty database and only logs a warning.** A policy
   is enough, so `BYPASSRLS` stays off, but a test must find a published table without one: after the next full copy,
   devices **delete** the rows they had.
3. **Deleted text stays in the PowerSync storage until its `compact` command runs.** Run it every night.
4. **PowerSync stores whole rows**, also the columns that no device receives.
5. **Keep `user_id` on the child tables.** Joins work, but use one bucket per parent row, with a limit of 1 000 per
   device.
6. **The admin API shares the public port.** It needs a token, but the proxy should route only the three device paths.
   CORS cannot be configured in the service.
7. **Turn off the usage reports** to the vendor, which are on by default.
8. **Plan 16 database connections, not 7,** and a WAL limit well above the size of the data.

## Setup

`journeyapps/powersync-service:1.31.1` (digest `sha256:c08305a4…db62d`, user 901) with Postgres 17, on one Linux computer.
Source database and `powersync_storage` in the same cluster. Devices were `@powersync/node` 1.4.1 clients; tokens came
from a small RS256 key server. The streams were like those of 02-architecture §2.13, with invented rows.

```yaml
telemetry: { disable_telemetry_sharing: true }
replication:
  connections: [{ type: postgresql, uri: !env PS_SOURCE_URI, sslmode: disable }]
storage: { type: postgresql, uri: !env PS_STORAGE_URI, sslmode: disable }
port: 8080
sync_config: { path: sync.yaml }
client_auth: { jwks_uri: 'http://…/jwks', audience: [powersync] }
api: { tokens: [!env PS_ADMIN_TOKEN] }
```

```yaml
config: { edition: 3 }
streams:
  user:
    auto_subscribe: true
    queries:
      - SELECT id, title FROM captures WHERE user_id = auth.user_id()
        AND tenant_id = auth.parameter('tenant_id') AND in_window = true
```

`!env` reads only variables that start with `PS_`. Several queries with the same filter share one bucket. The test used a
written admin token; the line with `PS_ADMIN_TOKEN` was not run.

## Measurements

| Case | Result |
|---|---|
| 1. Child table filtered on its own `user_id` | Reaches only that user in that tenant. A token without `tenant_id` gets only the reference rows |
| 1. Child table joined to its parent | Works. 50 parents gave 50 buckets |
| 2. `in_window` flips on a row and its child in one transaction | Both leave the device, and return, in less than 0.1 s |
| 2. Row deleted with its child, or given to another user | Leaves the device in less than 0.1 s |
| 3. Column selection | A column that is not selected does not reach the device |
| 4. First copy, row-level security, no policy for the role | **0 of 81 rows on a new device**, log warning `PSYNC_S1145`, no error. Later changes do arrive |
| 4. Same, with `BYPASSRLS` | 81 of 81, no warning |
| 4. Same, with `CREATE POLICY … TO powersync_repl USING (true)` | 81 of 81, the warning stays |
| 5. Key removed from the JWKS | Accepted for 300 s more, with a request every 5 s |
| 5. New key in the JWKS | The first request is refused and causes a refresh; the second is accepted |
| 5. `aud=api`, changed, unknown key, life over 24 h | All refused with 401 |
| 5. Expired token | Refused after 60 s; until then a new connection is accepted |
| 5. Open stream when its token expires | Closed by the service at that moment |
| 6. Slot invalidated (`wal_status = lost`) | The service makes a new slot and copies again without help; the device is right within 15 s |
| 6. `max_slot_wal_keep_size` of 64 MB with these 50 000 rows | **Endless loop:** each copy invalidates its own slot. No device gets data |
| 6. Slot dropped, `powersync_storage` recreated | Copy done 1 s after the start (81 rows); a command queued on the device survived and was uploaded |
| 7. Database restored to an earlier state | Rows written after the backup leave the device and new ones arrive, with and without recreating the storage, which was restored too |
| New row to device, 30 times | Less than 30 ms |
| 50 000 rows (22 MB), memory limit 512 MB | Copied in 13 s, then on a device in 1.7 s, on six at once in 7.6 s; peak 177 MB |
| WAL written by that copy | 112 MB, five times the table |
| Connections, source pool 2 and storage pool 5 | Up to 5 and 11 |

**Types.** `bigint` arrives exactly, but JavaScript reads values above 2^53 wrongly. `numeric` is text, `jsonb` is JSON
text, `timestamptz` is `2026-12-20T05:41:16.829872Z`, a boolean is 0 or 1. A table without an `id` column sends every row
with the same empty id, so a device cannot tell them apart: link tables need their own `id`, as planned.

**Key cache**, from [the
source](https://github.com/powersync-ja/powersync-service/blob/v1.31.1/packages/service-core/src/auth/CachedKeyCollector.ts):
refreshed after 5 minutes when a request arrives, and that request still uses the old keys. If the JWKS cannot be reached,
the old keys stay valid for up to an hour. Unknown keys cause a few refreshes and then about one a minute, so someone who
sends them can delay a new key by a minute.

**Text that stays.** After a row was deleted, its text was still in `bucket_data`. One run of `compact` removed it. After
50 000 rows were overwritten, a dump of the storage still held all 50 000 old texts; `compact` in its own container, with
512 MB, removed them in 9 s. A column outside every stream was in `current_data` for as long as the row existed. The log
contained user and tenant ids, but no tokens and no row text.

**Changing the streams** makes a new slot, copies everything again and renames the buckets, so every device downloads its
data again. With this little data that took 4 s, restart included.

**Paths.** Devices use `POST /sync/stream`, `GET /write-checkpoint2.json` and `POST /sync/checkpoint-request`. Admin paths
are `/api/admin/v1/*` and `/api/sync-rules/v1/*`; they refused requests without the token, and the one that runs SQL is
off by default. Health is at `/probes/startup`, `/probes/readiness` and `/probes/liveness`. `POST
/api/admin/v1/diagnostics` gives the state of the slot and the copy. The service answers every origin with
`Access-Control-Allow-Origin: *` and its configuration has no setting for that. This gives a foreign site nothing without
a token, because the service uses no cookies.

**Transport.** HTTP streaming is the default of the client libraries, except for React Native without Expo. WebSocket
works too.

## What follows

- 02-architecture: licence, role policy and its test, admin paths, CORS, connections, key rotation, storage clean-up.
- T0.5-04 generates the policy for `powersync_repl` with the publication, and tests each published table.
- T0.5-05 uses the configuration above, pools of 2 and 5, and a nightly `compact` in its own container.
- T0.6-03 routes only the three device paths and sets the CORS header. The web security policy needs no `wss:` entry.
- The runbook for an invalidated slot (T0.6-12) becomes: start the service and check. Recreating the storage is the second
  step.
- A key rotation waits 20 minutes instead of 75. After a leak, restart `powersync`: until then the leaked key opens the
  sync data of every user.

## Not tested

- The production server, its proxy, and Coolify. That is T0.5-05.
- Phones, browsers and the desktop app, and large amounts of data. That is SPIKE-01.
- A restore with pgBackRest. Here the files of the stopped database were copied, without the slots.
- A publication with a column list, which could keep columns out of the storage.
- A JWKS that cannot be reached, and versions other than 1.31.1.