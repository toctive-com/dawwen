# Server images

`infra/docker/Dockerfile` builds every server image, one target for each.

| Image | Contents |
|---|---|
| `api`, `worker` | Node and the production dependencies, without a shell or package manager |
| `sandbox` | The only image that opens files from outside (02-architecture §8.1.2): Node, our own static ffmpeg and ffprobe, sharp (libvips) and postal-mime. No shell or package manager ([docs/sandbox.md](sandbox.md)) |
| `web` | The web app and Caddy, on port 8080 without TLS: the proxy in front adds it. Caddy sends the security policy of `infra/web/csp.json` |
| `postgres` | Postgres 17 with pgvector and pgBackRest, from its own `infra/postgres/image/Dockerfile` ([docs/infra.md](infra.md#postgres)) |

The addresses of the API and of PowerSync are built into `web` (the build arguments `API_URL` and `POWERSYNC_URL`,
production's by default) until the app reads them when it runs (T0.7-09). Only the browser tests build it with others,
`https://localhost:8090` and `https://localhost:8092` ([dev-setup](dev-setup.md#end-to-end-tests)). The build copies
PowerSync's worker and SQLite into `/@powersync/` of the site.

The security policy names the same servers: `infra/web/caddy-csp.ts` writes it at the build from `infra/web/csp.json`,
`API_URL`, `POWERSYNC_URL` (also as `wss://`, for PowerSync's stream) and `STORAGE_URL` (`https://s3.dawwen.toctive.com` by
default), and the `Caddyfile` sends it with every answer. Only the browser tests set `CSP_REPORT_URI`, which adds a
`report-uri`: production has nowhere to collect reports. The browser tests check that the app runs under it
([dev-setup](dev-setup.md#end-to-end-tests)).

All run as a user without rights, with a read-only file system, no capabilities and a temporary `/tmp`.

```sh
pnpm images            # build, start and scan all; needs Docker
pnpm images api        # only one
```

The check runs each image with the rights it has in production. It calls `api` and `web`; `worker` must ask for its
database, and `postgres` must start with logical replication and have pgBackRest. `sandbox` runs without a network as
Compose runs it, as its own user 65533 in the group 65532: its ffmpeg must list the file protocol only, Node must fail
to reach the internet, a recording must go through a new Docker volume of the spool and a playlist with a URL must be
refused. A container of the worker's user (65532) writes the jobs and clears the spool, the sandbox must fail to change
anything in `in/`, and the spool directories of `sandbox` and `worker` must have the owners and modes of
[docs/sandbox.md](sandbox.md). Then it lists the packages and fails when

- the list is incomplete;
- `api`, `worker` or `web` contains a program that opens files from outside, or `sandbox` has none, by the package lists
  and by the files of the image (`ffmpeg`, `ffprobe`, `libav*`, `libvips`, `sharp`, `postal-mime` and the like), so a
  program without a package is found too;
- a package has a high, critical or unrated security problem **and a fixed version exists**.

Problems without a fix are only counted. Our own ffmpeg and Opus in `sandbox` have no package entry, so the scan cannot
see their problems; [docs/sandbox.md](sandbox.md#ffmpeg) says how they are followed. The sandbox has no network and no secrets, so that a problem in a decoder
reaches nothing.

## When the scan fails

1. Update what it names: a digest in the Dockerfile, a package in the catalog, or a module in `infra/web/caddy/go.mod`
   (`go get <module>@<version> && go mod tidy`).
2. If that is impossible, add a waiver to `security/waivers.json` with the `id`, the `package`, the `reason` why it cannot
   harm us, and the day it ends (`until`, at most 90 days away). After that day the check fails again.

We build Caddy ourselves, because its releases can wait weeks for security fixes of Go and of its libraries.

## Time-zone data

Governments change summer time at short notice, and Node brings its own time-zone data. Every Monday
`pnpm check:tzdata` compares the data in the `api` and `worker` images with the latest release. It warns when a newer one
exists, and fails when that one changes future times in Egypt.

Usually a new digest of the Node image in the Dockerfile solves it. If Node has no update yet, give the images the newer data:

1. Take the four `.res` files of the release from
   [unicode-org/icu-data](https://github.com/unicode-org/icu-data/tree/main/tzdata/icunew), directory `<release>/44/le`.
2. Copy them into a directory of the stage `node`, and set `ICU_TIMEZONE_FILES_DIR` to it.
3. Run the image with `--print process.versions.tz`. It must print the new release.

Remove both when Node has caught up. Phones and browsers use the data of their own system. The check does not look at Postgres.

## Publishing

`.github/workflows/images.yml` runs for `main` and for pull requests, except when only documents change. From `main` it
publishes `ghcr.io/toctive-com/dawwen-<image>:<commit>`, and `postgres` also under the tag of its files (once), the same files that were scanned, with signed statements of where
they were built and what they contain:

```sh
gh attestation verify oci://ghcr.io/toctive-com/dawwen-api:<commit> --repo toctive-com/dawwen
```

## Licences

Our code is AGPL-3.0-only; `LICENSE` is in every image. Dependencies keep their own licence files: npm packages next to
their code, Debian packages in `/usr/share/doc`, and the Go modules of Caddy in `/usr/share/licenses`.

ffmpeg in `sandbox` is built by us from the unchanged release, without its GPL and non-free parts: LGPL-2.1-or-later,
with Opus (BSD-3-Clause). `/usr/share/licenses/ffmpeg/SOURCE` names the archives and the configuration
([docs/sandbox.md](sandbox.md#ffmpeg)). libvips in sharp is LGPL-3.0-or-later, as an unchanged npm package. The source
of the Debian packages of the base images is at [snapshot.debian.org](https://snapshot.debian.org) under the version that
the image's package list names.
