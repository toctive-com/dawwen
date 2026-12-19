// SPDX-License-Identifier: AGPL-3.0-only
// Protects all stored secrets with the newest master key. Steps and variables: docs/secrets.md.
import { Keyring, rotateMasterKey } from '@dawwen/db';

const { DATABASE_OWNER_URL, DAWWEN_MASTER_KEY } = process.env;
if (!DATABASE_OWNER_URL || !DAWWEN_MASTER_KEY) {
  throw new Error('Set DATABASE_OWNER_URL and DAWWEN_MASTER_KEY');
}
const { version, rewrapped, verified } = await rotateMasterKey(
  DATABASE_OWNER_URL,
  new Keyring(DAWWEN_MASTER_KEY),
);
console.log(`Master key ${version}: ${rewrapped} secrets changed, ${verified} opened and correct.`);
