# Desktop installers

`.github/workflows/desktop.yml` builds the app for every change on `main` that is more than documents, and for pull requests
that change `apps/desktop`. The files are at the bottom of the page of the run, for 14 days, with their `SHA256SUMS`.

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

## Publish a release

1. Set the version in `apps/desktop/package.json` and merge that.
2. Tag the commit on `main` and push the tag: `git tag desktop-v0.1.0 && git push origin desktop-v0.1.0`.

The workflow stops when the tag is not the version, or not on `main`. If only the publishing fails, choose "Re-run failed
jobs": it uses the files that were built. Updates inside the app come with T0.7-10, certificates with T0.7-20.
