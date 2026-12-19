# Dawwen · دوّن

> "Write it down." A voice-first notes and planning assistant that understands **Egyptian Arabic**,
> files every thought into the right business, project and goal, and plans your day, week, month and year with you.

**Status:** planning. See [`docs/plan/`](docs/plan/) for the full product and engineering plan
and [`docs/plan/progress.html`](docs/plan/progress.html) for the feature tracker.

## What it does

- 🎙️ Speak naturally in Egyptian Arabic (code-switching and Franco-Arabic included). Dawwen transcribes it,
  understands it, and files it with the right business, project, priority, deadline and tags.
- 🤖 Talk to the agent to add, edit, sort and plan: daily plans, weekly reviews, seasons and yearly goals.
- 🏢 Built for running **multiple businesses** at once: workspaces, capacity budgets, cross-business conflicts, delegation.
- 📱 Runs on iOS, Android, web, Windows, macOS and Linux, offline-first.

## Stack (planned)

TypeScript monorepo (pnpm + Turborepo) · Expo / React Native (iOS, Android, web) · Tauri (desktop) ·
NestJS API (Fastify) · Postgres + Drizzle · local-first sync · OpenRouter for LLMs (configurable per task) · pluggable speech providers.

## License

[AGPL-3.0](LICENSE). If you run a modified version as a network service, you must publish your changes.
