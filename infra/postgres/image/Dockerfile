# SPDX-License-Identifier: AGPL-3.0-only
# ghcr.io/toctive-com/dawwen-postgres: Postgres 17 with pgvector, pgBackRest, the settings and the roles of Dawwen
# (02-architecture §8.1, §8.1.1, §9.2; docs/infra.md). Its tag is a hash of this directory, so a deploy restarts
# Postgres only when something here changed (tools/scripts/postgres-image.ts).
FROM pgvector/pgvector:pg17@sha256:5b07d56d9dff59b4dcfa6bb385f1870c9c4a2f30389bab4444e8d361e0739061
LABEL org.opencontainers.image.source=https://github.com/toctive-com/dawwen \
  org.opencontainers.image.licenses="AGPL-3.0-only AND PostgreSQL AND MIT"

# The pgBackRest of the PostgreSQL project's repository, which the base image already uses. The `pgbackrest` service of
# T0.6-06 runs this same image, so both always have the same version (02 §8.1).
ARG PGBACKREST_VERSION=2.60.2-1.pgdg13+1
# Security fixes of Debian that are newer than the base image come with the upgrade. gosu only serves to leave root, and
# this image never runs as root; its old Go runtime would be the image's largest set of known problems.
RUN apt-get update \
  && apt-get upgrade --yes \
  && apt-get install --yes --no-install-recommends "pgbackrest=${PGBACKREST_VERSION}" \
  && rm -rf /var/lib/apt/lists/* /usr/local/bin/gosu \
  # The service runs with a read-only root: the spool is a volume, logs and locks go to /tmp.
  && install --directory --owner=postgres --group=postgres --mode=0750 /var/spool/pgbackrest \
  && install --directory --mode=0755 /etc/postgresql/dawwen /etc/pgbackrest /usr/share/dawwen

COPY --chmod=0644 common.conf production.conf small.conf pg_hba.conf /etc/postgresql/dawwen/
COPY --chmod=0644 pgbackrest.conf /etc/pgbackrest/pgbackrest.conf
COPY --chmod=0644 roles.sql /usr/share/dawwen/roles.sql
COPY --chmod=0755 dawwen-roles pgbackrest-archive-push /usr/local/bin/
# Runs once, when the data directory is empty. Later changes: `docker compose exec postgres dawwen-roles`.
COPY --chmod=0755 initdb.sh /docker-entrypoint-initdb.d/10-dawwen.sh

# The database of the product; roles.sql runs in it.
ENV POSTGRES_DB=dawwen
USER postgres
CMD ["postgres", "-c", "config_file=/etc/postgresql/dawwen/production.conf"]
