# Working on Dawwen with a coding agent

Read [CONTRIBUTING.md](CONTRIBUTING.md) first: set-up, checks, commit format and pull requests are the same for
people and agents. This file adds what an agent tends to miss.

## Find the work

- The plan is in [`docs/plan/`](docs/plan/README.md). Task rows are in `docs/plan/features/E*.md` and `03-ai.md` §9.
- Take a task only when everything in its "Depends on" cell is `done` in `docs/plan/status.json`.
- Read the feature's Behavior, Edge cases and acceptance criteria, not only the task row. `02-architecture.md` is
  the source for tables, routes and package boundaries.
- Decisions (`D-…` in `00-decisions.md`) bind. Ask the owner before you contradict one, and before you spend money,
  use an external account or change a setting outside the repository.

## Rules

- Never write a secret to a file, a log, a commit or a message. Secrets live in `.env` (ignored by git) or in the
  service that uses them.
- Use made-up data in tests and examples. The repository is public.
- Every product table has `tenant_id`, row-level security and composite foreign keys that include the tenant.
- Mutations go through commands in `packages/core`, so people, the agent and sync share one path.
  [docs/commands.md](docs/commands.md) says how to add one.
- What reaches devices is decided by `packages/db/src/registry.ts`. [docs/sync.md](docs/sync.md) says how to add a synced
  table or an offline command, and which sync rules hold.
- All interface text comes from `packages/i18n`, in Arabic and English. Styles use `start` and `end`, never `left` and
  `right`. [docs/i18n.md](docs/i18n.md) says how to add and word a message.
- Put the acceptance criterion in the test title when a test covers it: `[F0.4-AC3]`.
- Do not edit generated files by hand: `progress.html`, the tables that `pnpm plan` writes, migrations that are
  already merged, `.env.example`, `*.gen.ts`.

## Before you open the pull request

1. Run the checks of CONTRIBUTING.md. Say in the description what you could not test.
2. Mark finished tasks: `python3 -I docs/plan/tools/tracker.py done T0.1-12`, with one `Closes T0.1-12` line each in the
   description. CI compares the two.
3. Do not claim a task is finished when a part is missing. Leave it open and write a `note` in `status.json`.
