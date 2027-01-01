# SPDX-License-Identifier: AGPL-3.0-only
# All server images, one target for each: api, worker, sandbox, web (docs/images.md).
# They run as a user without rights, and with a read-only file system.

FROM node:26-trixie-slim@sha256:93330489917cc57bb5e8a42bed374e39b892d93bb7b8389b61e2a139f434016c AS build
ENV CI=1 EXPO_NO_TELEMETRY=1 TURBO_TELEMETRY_DISABLED=1
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
# pnpm applies these patches while it fetches (patchedDependencies in pnpm-workspace.yaml).
COPY patches ./patches
RUN npm install --global "$(node --print 'require("./package.json").packageManager')" && pnpm fetch
COPY . .
# The scripts of the repository only install git hooks.
RUN pnpm install --offline --frozen-lockfile --ignore-scripts
# TODO(T0.7-09): the web app must learn the address of the API when it runs, because staging uses the same image.
# Until then only the browser tests change it (infra/compose/compose.e2e.yml).
ARG API_URL=https://api.dawwen.toctive.com POWERSYNC_URL=https://sync.dawwen.toctive.com
RUN APP_VARIANT=production EXPO_PUBLIC_API_URL="$API_URL" EXPO_PUBLIC_POWERSYNC_URL="$POWERSYNC_URL" \
  pnpm exec turbo run build \
  --filter=@dawwen/api --filter=@dawwen/worker --filter=@dawwen/sandbox --filter=@dawwen/mobile
# Each service with its production dependencies. Of our own code only the compiled files, the migrations, the AI
# catalog of the release (which `migrate` loads) and the prompt files (which `loadPrompt` of packages/ai reads at run
# time) stay, so nothing that happens to lie in a directory gets into an image (tools/scripts/docker-image.test.ts).
RUN for app in api worker sandbox; do \
    pnpm --filter "@dawwen/$app" deploy --legacy --prod --ignore-scripts "/out/$app" || exit 1; \
  done \
  && for directory in /out/* /out/*/node_modules/.pnpm/@dawwen*/node_modules/@dawwen/*; do \
    find "$directory" -mindepth 1 -maxdepth 1 \
      ! -name dist ! -name migrations ! -name catalog.snapshot.json ! -name prompts ! -name node_modules \
      ! -name package.json \
      -exec rm -rf {} + || exit 1; \
  done \
  && for app in api worker sandbox; do cp LICENSE "/out/$app/"; done
# The security policy of the web app for the servers it was built for (infra/web/caddy-csp.ts). After the build, so
# another storage address does not build everything again. Only the browser tests set CSP_REPORT_URI.
ARG STORAGE_URL=https://s3.dawwen.toctive.com CSP_REPORT_URI=
RUN mkdir /csp && API_URL="$API_URL" POWERSYNC_URL="$POWERSYNC_URL" STORAGE_URL="$STORAGE_URL" \
  CSP_REPORT_URI="$CSP_REPORT_URI" node infra/web/caddy-csp.ts > /csp/csp.caddy

# The spool directories with the owners and modes of production (docs/sandbox.md, docs/infra.md): the lane's directory
# and `in/` belong to the worker (65532) and are only readable by the group; `out/` belongs to the sandbox (65533), with
# the group 65532 and setgid, so the worker reads and deletes what the sandbox writes. COPY --from keeps owners and
# modes, and Docker copies them into an empty volume mounted there, so the dev volumes start right whichever of `worker`
# and `sandbox` mounts them first (compose.dev.yml). In production the host's directories are mounted over them. The
# numbers are SPOOL_UID, SPOOL_GID and SANDBOX_UID of packages/core/src/media/spool.ts; `pnpm images` checks them.
FROM alpine:3.25@sha256:deacde40308b959536d03736c06b3d40e090189155a25fe244ec5c606cf9dc2e AS spool
RUN for lane in /dirs/worker/spool/short /dirs/worker/spool/long /dirs/sandbox/spool; do \
    mkdir -p "$lane/in" "$lane/out" \
    && chown 65532:65532 "$lane" "$lane/in" && chmod 0750 "$lane" "$lane/in" \
    && chown 65533:65532 "$lane/out" && chmod 2770 "$lane/out" || exit 1; \
  done \
  && chown 65532:65532 /dirs/worker/spool && chmod 0750 /dirs/worker/spool \
  && mkdir /dirs/sandbox/work && chown 65533:65532 /dirs/sandbox/work && chmod 0700 /dirs/sandbox/work

FROM gcr.io/distroless/nodejs26-debian13:nonroot@sha256:1999add58ac3e8267655ac284abb7a518edd4bc39c2d41fa77beb50844421661 AS node
LABEL org.opencontainers.image.source=https://github.com/toctive-com/dawwen org.opencontainers.image.licenses=AGPL-3.0-only
ENV NODE_ENV=production
WORKDIR /app

FROM node AS api
COPY --from=build /out/api ./
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --start-period=20s \
  CMD ["/nodejs/bin/node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT ?? 8080) + '/healthz').then(({ ok }) => process.exit(ok ? 0 : 1), () => process.exit(1))"]
CMD ["dist/main.js"]

# No ffmpeg, image decoder or MIME parser: files from outside are opened only in `sandbox`.
FROM node AS worker
COPY --from=spool /dirs/worker /
COPY --from=build /out/worker ./
# The thresholds of the security alert class (06-quality §8.3), read at start.
COPY infra/alerts/security.yaml ./alerts/security.yaml
ENV ALERT_RULES_DIR=/app/alerts
CMD ["dist/main.js"]

# ffmpeg and ffprobe for `sandbox`: built from source, static, LGPL, with the file protocol only and the allowed
# containers and codecs only (infra/sandbox/build-ffmpeg.sh, docs/sandbox.md).
FROM alpine:3.25@sha256:deacde40308b959536d03736c06b3d40e090189155a25fe244ec5c606cf9dc2e AS ffmpeg
ARG OPUS_VERSION=1.6.1 FFMPEG_VERSION=9.1
RUN apk add --no-cache build-base nasm pkgconf
ADD --checksum=sha256:6ffcb593207be92584df15b32466ed64bbec99109f007c82205f0194572411a1 \
  https://downloads.xiph.org/releases/opus/opus-${OPUS_VERSION}.tar.gz /src/
# ffmpeg.org sometimes resets connections for minutes at a time. Debian's mirror serves the same tarball byte for byte
# (its `orig` file) while Debian carries that version, so it is the fallback; the checksum still decides what is built.
ARG FFMPEG_SHA256=1a4d394ae63d190a526cd052eb4415c156b5c5e2df37efab41a7de0b8fde2433
RUN set -eu; \
  file="/src/ffmpeg-${FFMPEG_VERSION}.tar.xz"; \
  for url in "https://ffmpeg.org/releases/ffmpeg-${FFMPEG_VERSION}.tar.xz" \
    "https://deb.debian.org/debian/pool/main/f/ffmpeg/ffmpeg_${FFMPEG_VERSION}.orig.tar.xz"; do \
    if wget -q -T 60 -O "$file" "$url" && echo "${FFMPEG_SHA256}  $file" | sha256sum -c -s; then exit 0; fi; \
    echo "ffmpeg source: $url failed, trying the next one" >&2; rm -f "$file"; \
  done; \
  echo "ffmpeg source: no URL gave the expected tarball" >&2; exit 1
COPY infra/sandbox/build-ffmpeg.sh /usr/local/bin/
RUN OPUS_VERSION="$OPUS_VERSION" FFMPEG_VERSION="$FFMPEG_VERSION" build-ffmpeg.sh

# The only image that opens files from outside. It runs without a network and without secrets, so it has no shell and
# no package manager either: Node, the code, and the two programs above.
FROM node AS sandbox
# Our code is AGPL; ffmpeg as built here is LGPL, and Opus BSD (docs/images.md).
LABEL org.opencontainers.image.licenses="AGPL-3.0-only AND LGPL-2.1-or-later AND BSD-3-Clause"
COPY --from=ffmpeg /opt/ffmpeg/bin/ffmpeg /opt/ffmpeg/bin/ffprobe /usr/local/bin/
COPY --from=ffmpeg /opt/licenses /usr/share/licenses
COPY --from=spool /dirs/sandbox /
COPY --from=build /out/sandbox ./
HEALTHCHECK --interval=10s --timeout=3s --start-period=10s CMD ["/nodejs/bin/node", "dist/health.js"]
CMD ["dist/index.js"]

FROM golang:1.27-trixie@sha256:0927a69e8e51ee2a7c8a9eebd81faf0dc9b363f3192a7e84f8c9b41635565f3c AS caddy
WORKDIR /src
COPY infra/web/caddy/go.mod infra/web/caddy/go.sum ./
RUN go mod download
COPY infra/web/caddy/main.go ./
RUN CGO_ENABLED=0 go build -trimpath -ldflags='-s -w' -o /caddy .
# The licences of everything in the program.
RUN go list -deps -f '{{with .Module}}{{.Path}} {{.Dir}}{{end}}' . | sort -u | while read -r module directory; do \
    for file in "$directory"/LICEN[CS]E* "$directory"/NOTICE* "$directory"/COPYING*; do \
      [ ! -f "$file" ] || install -D -m 644 "$file" "/licenses/$module/$(basename "$file")"; \
    done; \
  done

FROM gcr.io/distroless/static-debian13:nonroot@sha256:8ce6dd87e9823c5b48dcfb2c8604714ccb351ce59607327bcc4957448da279b5 AS web
LABEL org.opencontainers.image.source=https://github.com/toctive-com/dawwen org.opencontainers.image.licenses=AGPL-3.0-only
COPY --from=caddy /caddy /usr/bin/caddy
COPY --from=caddy /licenses /usr/share/licenses
COPY LICENSE /usr/share/licenses/dawwen/LICENSE
COPY infra/web/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /csp/csp.caddy /etc/caddy/csp.caddy
COPY infra/web/well-known /etc/caddy/.well-known
COPY --from=build /repo/apps/mobile/dist /srv
ENV XDG_CONFIG_HOME=/tmp XDG_DATA_HOME=/tmp
EXPOSE 8080
CMD ["/usr/bin/caddy", "run", "--config", "/etc/caddy/Caddyfile"]
