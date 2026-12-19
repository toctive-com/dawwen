// SPDX-License-Identifier: AGPL-3.0-only
// Adds sample data to the local development database of infra/compose/compose.dev.yml.
import { seed } from '@dawwen/db';

await seed('postgres://dawwen_owner:dawwen_owner@localhost:54329/dawwen');
console.log('The development database has sample data.');
