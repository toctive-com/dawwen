# apps/desktop

The Tauri v2 shell around the web export of `apps/mobile`. It contains no UI code.

It needs Rust and the [Tauri system packages](https://v2.tauri.app/start/prerequisites/), so its native commands are
kept out of `pnpm dev`, `pnpm build` and `pnpm test`:

```sh
pnpm --filter @dawwen/desktop app:dev    # window on the Metro dev server
pnpm --filter @dawwen/desktop app:build  # exports the web app, then builds the installers
pnpm exec turbo run build --filter=@dawwen/mobile && pnpm --filter @dawwen/desktop app:test
pnpm --filter @dawwen/desktop app:build:e2e && pnpm --filter @dawwen/desktop app:e2e  # opens the real app
```

Installers for all systems, how to install them, and releases: [docs/desktop.md](../../docs/desktop.md).
