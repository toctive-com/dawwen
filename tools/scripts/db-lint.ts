// SPDX-License-Identifier: AGPL-3.0-only
// Checks the tenant isolation of the local development database. CI runs the same check on a new database.
import { lintDatabase } from '@dawwen/db';

const problems = await lintDatabase('postgres://dawwen_owner:dawwen_owner@localhost:54329/dawwen');
for (const problem of problems) console.error(problem);
if (problems.length > 0) process.exit(1);
console.log('Every table is isolated by tenant.');
