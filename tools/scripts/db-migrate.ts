// SPDX-License-Identifier: AGPL-3.0-only
// Migrates the local development database of infra/compose/compose.dev.yml.
import { migrate } from '@dawwen/db';

await migrate('postgres://dawwen_owner:dawwen_owner@localhost:54329/dawwen');
console.log('The development database is up to date.');
