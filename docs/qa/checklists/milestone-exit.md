# Milestone exit

**For:** the exit of every milestone from M1 · **Time:** 20 minutes, besides the runs it links · **Devices:** none, the
runs happen on GitHub's runners

How to sign: [README](README.md); use the milestone in place of the version, such as `- [x] 2027-02-10, M1: …`. These
are the durability clauses of [06-quality](../../plan/06-quality.md) §10.3; the exit criteria of the milestone itself are
in [05-roadmap](../../plan/05-roadmap.md). M0 has no chaos or k6 clause (05-roadmap M0); its durability evidence is the
restore and rollback drills.

## Before you start

1. Open the runs of `nightly.yml` of the week of the exit (Actions, Nightly). If the last one is older than the week, run
   it (Run workflow) on `main`.
2. Have the [chaos suite](../chaos.md) page open: it says what each scenario checks.

## Checks

- [ ] Open the job "Chaos" of a nightly run of the exit week on `main`. → It passed, its summary lists every scenario
      `passed` or `pending`, and no scenario that could run is `pending`. Link the run in the release notes.
- [ ] [F0.6-AC11] In the summary of that run, open `archive-outage`. → Each of the three cases (unreachable, expired key,
      wrong bucket scope) has every check ✅: writes taken, the queue past 25 % and 50 % and dropped at its bound, the full
      backup after B2 returns, a restore after it that succeeds and one inside the gap that is refused.
- [ ] In the same summary, read the "not checked yet" lines. → Each names a part that is still not built; a part that
      has landed in this milestone has become a check (open an issue for any that has not).
- [ ] Open the job "k6" of the same night (from `T0.6-10`). → The budgets of 06-quality §5 are within trend.
- [ ] Open the report of this month's restore drill (D-112, [restore](../../ops/restore.md)). → It passed and is less
      than 35 days old.
