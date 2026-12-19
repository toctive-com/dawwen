# SPIKE-13: row-level security with Drizzle

**Question.** What does one transaction per tenant cost, and do pooled connections keep tenants apart
(02-architecture §10.1, ADR-06)?

**Result: go.** Setting the tenant and checking the policy adds about 0.15 ms to a transaction. The connection budget of
02-architecture §8.1.1 stands, and no pooler is needed at launch.

## Measurements

Postgres 17 in a local container, 200 tenants with 1,000 workspaces each, a pool of 12 connections, 2026-12-19 on a
16-thread Linux workstation. The server has fewer resources: compare the rows, not the absolute numbers.

| Read one row by id | 1 caller, p50 / p95 | 12 callers, p50 / p95 | 50 callers, p50 / p95 |
|---|---|---|---|
| No transaction, no policy | not recorded | 1.98 / 4.03 ms | 9.44 / 11.81 ms |
| Transaction, no policy | 0.63 / 0.93 ms | 2.91 / 5.62 ms | 13.09 / 15.68 ms |
| `withTenant()` | 0.77 / 1.14 ms | 3.26 / 6.19 ms | 15.49 / 18.63 ms |

Reading the 1,000 ids of a tenant took 0.88 ms with `WHERE tenant_id = …` and 1.36 ms with `withTenant()`, which
includes its transaction. The policy uses the `(tenant_id, …)` index (`Index Cond: tenant_id = current_setting(…)`).

## What follows

- Most of the cost is the round trips of `BEGIN`, `set_config` and `COMMIT`. Put the queries of one request in one
  `withTenant()` call.
- The scope ends with the transaction. Tests run every read, change and deletion against another tenant on a pool
  with one connection, and 60 parallel transactions for two tenants on three connections
  (`packages/db/src/database.integration.test.ts`).
- A forgotten scope fails with an error. The tables that sign-in reads return no rows instead.
- Drizzle's errors contain the values of the query. `DatabaseError` replaces them, so logs never get a user's words.

## Not tested

pgbouncer in transaction mode: the test container did not accept connections, and no pooler is planned at launch.
Test `withTenant()` and prepared statements through it before adding one (trigger in 02-architecture §8.1.1).
The effect on the PowerSync role belongs to SPIKE-02.
