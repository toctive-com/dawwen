# Nightly checks

`.github/workflows/nightly.yml` runs every night at 00:00 UTC (02:00 in Cairo in winter) and on demand (Actions, Nightly,
Run workflow). It is the `nightly.yml` of [06-quality](../plan/06-quality.md) §6.1 (T0.7-18). Everything runs on
GitHub's runners, against the ephemeral stack of `infra/compose/compose.e2e.yml` where a stack is needed: nothing reaches
staging or production, and no job reads a secret (D-023, 06-quality §2.7).

| Job | What it checks | Where it is described |
|---|---|---|
| Browser tests | Every browser test in Chromium, Firefox and WebKit, in Arabic and English (`web-e2e.yml`, the same jobs as `ci.yml`) | [Development setup](../dev-setup.md#end-to-end-tests) |
| Desktop | The installers and the WebdriverIO tests of the app on macOS, Windows and Linux (`desktop-build.yml`) | [Desktop installers](../desktop.md) |
| Pseudo-locale screenshots | Every screen without an account in `en-XA` and `ar-XB`; the pictures stay with the run for 14 days | [i18n](../i18n.md#find-untranslated-text) |
| Dependency audit | `pnpm audit` and `cargo deny check advisories` | `security.yml` runs the same weekly |
| Commands of released apps | The recorded commands of every release, uploaded to this server | [Commands](../commands.md#what-released-apps-upload) |
| Chaos | The chaos and durability scripts on a stack of their own: Postgres restarts, a worker killed mid-job, the object store down, a flapping network, B2 failing for 48 hours; the report stays with the run for 30 days | [Chaos suite](chaos.md) |
| Flaky tests | Browser tests that passed only on the retry, and quarantined tests past their date | [Flaky tests](../dev-setup.md#flaky-tests) |
| Issues | One issue per failing job, one per flaky test | below |

## Issues

The last job writes issues with the token of the run, which may only write issues. A failing or cancelled job opens an
issue labelled `nightly`, titled `Nightly: <area> (<job>) fails`; while that issue is open, later failures are added
to it as comments, so each area has at most one open issue. Close it when the job passes again. A flaky test gets an
issue labelled `flaky`, with the entry of `quarantine.json` that would quarantine it. A run outside `main` (a run of
the workflow on a branch) only prints what it would write.

## Jobs to come

Each joins `nightly.yml` with its task, in M1: Android and iOS Maestro with a tablet and an iPad (T0.7-03), k6 load at
ten times one user (T0.6-10), on-device core parity (T0.7-22) and the previous store and
desktop builds (T0.7-33). A new job is also added to `needs` of the job "Issues" and to `AREAS` of
`tools/scripts/nightly-issues.ts`.
