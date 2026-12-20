// SPDX-License-Identifier: AGPL-3.0-only
// Migrates the local development database of infra/compose/compose.dev.yml.
import { seedCatalog } from '@dawwen/ai';
import { migrate } from '@dawwen/db';

const owner = 'postgres://dawwen_owner:dawwen_owner@localhost:54329/dawwen';
await migrate(owner);
await seedCatalog(owner);
console.log('The development database is up to date.');
