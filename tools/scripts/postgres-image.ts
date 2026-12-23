// SPDX-License-Identifier: AGPL-3.0-only
// The tag of ghcr.io/toctive-com/dawwen-postgres is a hash of the files it is built from (infra/postgres/image), not the
// commit like the other images: Compose recreates a container whose image changed, and Postgres should restart only when
// its own image did. A tag is published once and never moved (.github/workflows/images.yml).
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const POSTGRES_IMAGE_DIR = resolve(import.meta.dirname, '../../infra/postgres/image');
export const POSTGRES_IMAGE = 'ghcr.io/toctive-com/dawwen-postgres';

/** `17-` and the first 16 hex digits of a SHA-256 over the name and contents of every file in the directory. */
export function postgresImageTag(directory = POSTGRES_IMAGE_DIR): string {
  const hash = createHash('sha256');
  for (const name of readdirSync(directory).sort()) {
    hash
      .update(`${name}\0`)
      .update(readFileSync(join(directory, name)))
      .update('\0');
  }
  return `17-${hash.digest('hex').slice(0, 16)}`;
}
