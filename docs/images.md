# Server images

`infra/docker/Dockerfile` builds every server image, one target for each.

| Image | Contents |
|---|---|
| `api`, `worker` | Node and the production dependencies, without a shell or package manager |
| `sandbox` | The only image with ffmpeg and, later, the image and mail parsers (02-architecture §8.1.2) |
| `web` | The web app and Caddy, on port 8080 without TLS: the proxy in front adds it |

All run as a user without rights, with a read-only file system and no capabilities. `web` and `sandbox` need a writable
`/tmp`.

```sh
pnpm images            # build, start and scan all; needs Docker
pnpm images api        # only one
```

The check starts each image as in production, calls it, and fails when

- `api`, `worker` or `web` contains a program that opens files from outside, or `sandbox` has none;
- a package has a high or critical security problem **and a fixed version exists**.

Problems without a fix are only counted. The sandbox has many, from ffmpeg, which is why it has no network and no secrets.

## When the scan fails

1. Update what it names: a digest in the Dockerfile, a package in the catalog, or a module in `infra/web/caddy/go.mod`
   (`go get <module>@<version> && go mod tidy`).
2. If that is impossible, add a waiver to `security/waivers.json` with the `id`, the `reason` why it cannot harm us, and
   the day it ends (`until`). After that day the check fails again.

We build Caddy ourselves, because its releases can wait weeks for security fixes of Go and of its libraries.

## Publishing

`.github/workflows/images.yml` runs for `main`, and for pull requests that change how images are built. From `main` it
publishes `ghcr.io/toctive-com/dawwen-<image>:<commit>`, the same files that were scanned, with signed statements of where
they were built and what they contain:

```sh
gh attestation verify oci://ghcr.io/toctive-com/dawwen-api:<commit> --repo toctive-com/dawwen
```
