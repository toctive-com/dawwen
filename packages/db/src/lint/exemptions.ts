// SPDX-License-Identifier: AGPL-3.0-only
// Objects without a tenant (02-architecture §2.1.1). A change needs the owner's review (.github/CODEOWNERS), and an
// entry may never cover a table with user content.
export const EXEMPT_SCHEMAS: Record<string, string> = {
  pgboss: 'Third-party job queue. Jobs carry ids only, and the worker sets the tenant from them.',
  drizzle: 'List of the migrations that ran. Only dawwen_owner can write it.',
};
