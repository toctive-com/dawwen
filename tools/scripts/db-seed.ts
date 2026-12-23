// SPDX-License-Identifier: AGPL-3.0-only
// Adds the synthetic demo tenant to the local development database of infra/compose/compose.dev.yml, or to the
// database of DATABASE_OWNER_URL (a demo on staging, the probes on production).
import { seed } from '@dawwen/db';

await seed(
  process.env.DATABASE_OWNER_URL ?? 'postgres://dawwen_owner:dawwen_owner@localhost:54329/dawwen',
);
console.log('The database has the synthetic demo tenant.');
