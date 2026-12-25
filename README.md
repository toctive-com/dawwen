# Dawwen · دوّن

> "Write it down." A voice-first notes and planning assistant that understands **Egyptian Arabic**,
> files every thought into the right business, project and goal, and plans your day, week, month and year with you.

**Status:** early scaffold, not usable yet. See [`docs/plan/`](docs/plan/) for the full product and engineering plan
and [`docs/plan/progress.html`](docs/plan/progress.html) for the feature tracker.

## What it does

- 🎙️ Speak naturally in Egyptian Arabic (code-switching and Franco-Arabic included). Dawwen transcribes it,
  understands it, and files it with the right business, project, priority, deadline and tags.
- 🤖 Talk to the agent to add, edit, sort and plan: daily plans, weekly reviews, seasons and yearly goals.
- 🏢 Built for running **multiple businesses** at once: workspaces, capacity budgets, cross-business conflicts, delegation.
- 📱 Runs on iOS, Android, web, Windows, macOS and Linux, offline-first.

## Stack

TypeScript monorepo (pnpm + Turborepo) · Expo / React Native (iOS, Android, web) · Tauri (desktop) ·
NestJS API (Fastify) · Postgres + Drizzle · local-first sync · OpenRouter for LLMs (configurable per task) · pluggable speech providers.

## Development

You need Node 26, pnpm and Docker. [The setup guide](docs/dev-setup.md) has the details.

Running the server: [docs/infra.md](docs/infra.md) and the runbooks in [docs/ops/](docs/ops/README.md). Releases of the
server, the apps and the desktop installers: [docs/release.md](docs/release.md).

```sh
pnpm install
pnpm dev          # Postgres, API on :8080, web app on :8081, worker
pnpm lint         # licence headers, architecture rules, ESLint
pnpm typecheck
pnpm test
pnpm test:integration  # needs Docker
pnpm test:gallery      # pictures of the components; docs/design-system.md, "The gallery"
pnpm test:coverage     # all unit tests, with minimum coverage
pnpm build
pnpm api-client       # after a change of the API: updates packages/api-client
pnpm images           # server images: build, start and scan; needs Docker
```

Each app documents its settings in `.env.example`; `pnpm dev` copies it to `.env`. The files are generated from the
schema in `src/env.ts` with `pnpm env:example`.

`pnpm install` also installs git hooks: they format and lint staged files, block secrets, build output and large files,
and check that commit messages follow [Conventional Commits](https://www.conventionalcommits.org).

Every pull request runs the same checks in GitHub Actions, without secrets, so they also pass for forks.

Apps live in `apps/`, shared code in `packages/`. Which package may import which is defined in
[the architecture](docs/plan/02-architecture.md) and enforced by `pnpm lint`. The desktop shell also needs Rust: see
[`apps/desktop`](apps/desktop/README.md).

## Contributing

[CONTRIBUTING.md](CONTRIBUTING.md) explains how to help and how changes are made. Report security problems through the
[private form](SECURITY.md), not in an issue.

## License

[AGPL-3.0](LICENSE). If you run a modified version as a network service, you must publish your changes.

The IBM Plex fonts are © IBM Corp. under the [SIL Open Font License 1.1](apps/mobile/public/fonts/OFL.txt).
