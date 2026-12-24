# Desktop installers

`.github/workflows/desktop.yml` builds the app for every change on `main` that is more than documents, and for pull requests
that change `apps/desktop`; the jobs are in `desktop-build.yml`, which `nightly.yml` also runs every night. The files are at the bottom of the page of the run, for 14 days, with their `SHA256SUMS`.

| System | File |
|---|---|
| macOS, Apple and Intel | `.dmg` |
| Windows x64 | `-setup.exe`, or `.msi` for managed computers |
| Linux x64 | `.AppImage`, `.deb` or `.rpm`; needs glibc 2.35, as in Ubuntu 22.04 and Debian 12 |

## Install

The installers have no certificate of Apple or Microsoft yet (D-016), so the system warns about them. Take them only from
this repository, and check them first:

```sh
sha256sum --check --ignore-missing SHA256SUMS               # Linux
shasum -a 256 --check --ignore-missing SHA256SUMS           # macOS
gh attestation verify <file> --repo toctive-com/dawwen      # files of a release: built by this repository
```

In PowerShell, compare the line in `SHA256SUMS` with `Get-FileHash <file>`.

- **macOS:** drag the app to Applications and open it. macOS refuses. Open System Settings → Privacy & Security, scroll
  down, and choose **Open Anyway**. Once is enough for each version.
- **Windows:** when SmartScreen says that it protected the PC, choose **More info** → **Run anyway**.
  With Smart App Control on (Windows 11, Settings → Privacy & security), there is no such choice, and the app cannot be
  installed until it has a certificate. Do not turn Smart App Control off for it: turning it on again can need a new
  installation of Windows.
- **Linux:** `sudo apt install ./<file>.deb`, `sudo dnf install ./<file>.rpm`, or make the AppImage executable
  (`chmod +x`) and start it. The AppImage needs FUSE 2
  (`libfuse2`, or `libfuse2t64` on newer systems).

The steps for macOS and Windows follow the documents of Apple and Microsoft and have not been tried with these files.

## Tests of the real app

`apps/desktop/test/app.integration.test.ts` opens the app and looks at its window: Arabic, right to left, with our font, and
without a way to other sites or files, and that it reaches only its own entries of the keychain. `desktop.yml` runs it on macOS, Windows and Linux, and keeps a picture of the window
(`window-*`).

```sh
pnpm --filter @dawwen/desktop app:build:e2e
pnpm --filter @dawwen/desktop app:e2e
```

- The tests use WebdriverIO. It talks to a small server inside the app (`tauri-plugin-wdio-webdriver`), which is only there in
  a build with the Cargo feature `e2e`. `desktop.yml` checks the apps that go into the installers for it, and `pnpm check:desktop` that no other feature turns it on.
- `@wdio/tauri-service` is not used: it needs `withGlobalTauri` and more rights for the window, and then the tests would
  open another app than the one we ship.
- On Linux the system needs the language `ar_EG.UTF-8` (`sudo locale-gen ar_EG.UTF-8`), and without a screen `xvfb-run`.
- On Windows the test names the language itself (`DAWWEN_E2E_LANGUAGE`, only in the `e2e` build), because a web view has the
  display language of Windows there.
- Hotkeys, the tray and notifications are out of reach of these tests; they get Rust tests, and their lines in the
  [checklist](qa/checklists/desktop.md) come with the features (F1.8).

## Publish a release

1. Set the version in `apps/desktop/package.json` and merge that.
2. Tag the commit on `main` and push the tag: `git tag desktop-v0.1.0 && git push origin desktop-v0.1.0`.

The workflow stops when the tag is not the version, or not on `main`. If only the publishing fails, choose "Re-run failed
jobs": it uses the files that were built. Updates inside the app come with T0.7-10, certificates with T0.7-20.

## What the app may do on the computer

The window will hold all notes, so it gets as few rights as possible (02-architecture §9.7):

- **It shows only the app.** Links to other sites do not open in it, and it opens no second window
  (`src-tauri/src/lib.rs`). Opening links in the browser comes with the first feature that has them.
- **It calls only our servers.** The rules are in `infra/web/csp.json`, which the `web` image sends too ([images](images.md)).
  `app:build` fills in the servers of `EXPO_PUBLIC_API_URL` (`infra/web/csp.ts`): for `https://api.example.com` also
  `sync.` and `s3.`, and PowerSync's stream as `wss://sync.`. Without it, the app works only with a local server, as the
  installers from `main` do for now. The build for the tests records every violation of these rules, and the last test of
  `app:e2e` fails on any (F0.7 AC 13).
- **It uses single permissions of a few plugins.** `pnpm check:desktop` fails for the shell plugin, for wildcards and
  `default` sets, for making windows, for files outside the data of the app, and for links that are not `https:` or `mailto:`.

- **It keeps the session in the keychain of the system** (Keychain on macOS, Credential Manager on Windows, the Secret
  Service on Linux), under `com.toctive.dawwen`. The window reaches it only through `keychain_read`, `keychain_write` and
  `keychain_delete` (`src-tauri/src/keychain.rs`), and only for the entries `session` and `device`, up to 2 KB each. A Linux
  without a Secret Service (no GNOME Keyring or KWallet) keeps the session in memory: the app then asks to sign in at each
  start. It never writes the token to a file.

The address for crash reports joins `csp.json` with F0.8. After a change of `csp.json`, copy it to `src-tauri/tauri.conf.json` with the local servers; a test shows the difference.

Links such as `dawwen://capture/text` are read by `parseDeepLink` in `packages/core`. Any website can open one, so it knows
each path and parameter, and a link only opens a screen. The app registers for them with T0.4-06.

## Sync

The app runs the sync of the web app ([docs/sync.md](sync.md#on-the-device)), but only where its pages come from an
ordinary origin: Windows (`http://tauri.localhost`). On macOS and Linux they come from `tauri://localhost`, where WebKit
refuses PowerSync's worker as a cross-origin module, so the app opens no database there and keeps its own theme and
language ([SPIKE-01](spikes/SPIKE-01.md#desktop-on-linux)). Serving the pages from an origin that may start workers comes
with T0.5-13. The check of the security rules in `app:e2e` therefore covers what the app does before sign-in; PowerSync's worker, its
WebAssembly and the stream join it with T0.5-13. A test that signs in must sign out at its end: the session stays in the keyring of your user, not in the
temporary home that `test/driver.ts` gives the app.
