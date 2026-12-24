# Server images

`infra/docker/Dockerfile` builds every server image, one target for each.

| Image | Contents |
|---|---|
| `api`, `worker` | Node and the production dependencies, without a shell or package manager |
| `sandbox` | The only image with ffmpeg and, later, the image and mail parsers (02-architecture §8.1.2) |
| `web` | The web app and Caddy, on port 8080 without TLS: the proxy in front adds it |
| `postgres` | Postgres 17 with pgvector and pgBackRest, from its own `infra/postgres/image/Dockerfile` ([docs/infra.md](infra.md#postgres)) |

The address of the API is built into `web` (the build argument `API_URL`, production's by default) until the app reads it
when it runs (T0.7-09). Only the browser tests build it with another, `https://localhost:8090`
([dev-setup](dev-setup.md#end-to-end-tests)).

All run as a user without rights, with a read-only file system, no capabilities and a temporary `/tmp`.

```sh
pnpm images            # build, start and scan all; needs Docker
pnpm images api        # only one
```

The check runs each image with the rights it has in production. It calls `api` and `web`; `worker` must ask for its
database, `sandbox` must have ffmpeg, and `postgres` must start with logical replication and have pgBackRest. Then it lists the packages and fails when

- the list is incomplete;
- `api`, `worker` or `web` contains a program that opens files from outside, or `sandbox` has none;
- a package has a high, critical or unrated security problem **and a fixed version exists**.

Problems without a fix are only counted. The sandbox has many, from ffmpeg, which is why it has no network and no secrets.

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

ffmpeg in `sandbox` is Debian's unchanged package, built with GPL parts. Its source, and that of every other Debian package,
is at [snapshot.debian.org](https://snapshot.debian.org) under the version that the image's package list names.
