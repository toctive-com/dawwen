# Contributing to Dawwen

Thank you for your interest. Dawwen is at an early stage: the plan is written, and the app is being built milestone
by milestone.

## What helps now

- **Bugs and ideas:** open an [issue](https://github.com/toctive-com/dawwen/issues/new/choose).
- **Egyptian Arabic:** tell us about wording that sounds wrong, or expressions the app should understand.
- **Code:** open an issue first. We have not settled the licence terms for outside contributions yet, so we cannot
  merge code from outside the team for now.

Security problems go through the [private form](SECURITY.md), not through issues. Everyone here follows the
[code of conduct](CODE_OF_CONDUCT.md).

**This repository is public.** Never post real notes, recordings, transcripts, phone numbers or credentials, whether
yours or someone else's. Make up an example that shows the same problem.

## Set up

The [README](README.md#development) lists the tools and commands. `pnpm install` also installs the git hooks.

## Make a change

1. Pick a task from [the plan](docs/plan/). Tasks have ids such as `T0.1-09`, and decisions such as `D-071` are in
   [`00-decisions.md`](docs/plan/00-decisions.md). If a change contradicts a decision, discuss the decision first.
2. Create a branch from `main`, for example `feat/m0-community-files`.
3. Add or update tests with the change, and the documentation when behaviour, settings or an API change.
4. Run the checks:

   ```sh
   pnpm format
   pnpm lint
   pnpm typecheck
   pnpm test
   pnpm test:integration # needs Docker
   ```

5. Write commit messages as [Conventional Commits](https://www.conventionalcommits.org): `feat: …`, `fix: …`.
6. Finished a task? Run `python3 -I docs/plan/tools/tracker.py done T0.1-09`. After other changes to the plan, run
   `pnpm plan`, which checks it and updates its generated numbers.
7. A test that proves an acceptance criterion of the plan starts its title with the name: `[F0.5-AC9] …`. `pnpm plan:coverage`
   lists the criteria without a test. What only a person can check goes into `docs/qa/checklists/F0.5-<name>.md` as
   `- [ ] [F0.5-AC1] what to do and to see`, and counts once it is signed ([how](docs/qa/checklists/README.md)).
8. Open a pull request. List each finished task on its own line as `Closes T0.1-09`. `main` accepts a change when
   "CI passed" and "Security passed" are green.

## Rules the checks enforce

- Source files start with the line `SPDX-License-Identifier: AGPL-3.0-only`.
- Packages import each other only as [the architecture](docs/plan/02-architecture.md) allows.
- Prompts, AI schemas, AI context builders and model defaults stay inside the eval-trigger paths of
  [06-quality §3](docs/plan/06-quality.md#3-ai-eval-gating), so a change to them runs the AI eval (`pnpm check:eval-paths`).
- Test data is made up. Egyptian mobile numbers, national ids and real email addresses fail the check.
- Dependencies need a licence that is compatible with the AGPL. The list is in `tools/scripts/check-licences.ts` for
  npm and `apps/desktop/src-tauri/deny.toml` for Rust.

## Dependencies

Each npm version is written once, in the catalog of `pnpm-workspace.yaml`. pnpm installs only versions that are at
least seven days old.

[Renovate](https://docs.renovatebot.com) opens the update pull requests every Monday
([configuration](.github/renovate.json)):

- Patches of development tools merge by themselves when the checks pass. Everything else waits for a person.
- The Expo SDK chooses the versions of React, React Native and some native modules, so Renovate skips them and new SDKs.
  `pnpm --filter @dawwen/mobile exec expo install --check` lists the expected versions; write them in the catalog.
- Other major versions wait for a tick in the "Dependency Dashboard" issue.
- A gitleaks update also needs the new checksums in `tools/scripts/gitleaks.ts`.
