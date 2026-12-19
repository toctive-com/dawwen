// SPDX-License-Identifier: AGPL-3.0-only
/**
 * The only tenant without users. It holds reference data shared by everyone, and sign-in attempts whose tenant is not
 * known yet (02-architecture §2.1, §2.2).
 */
export const SYSTEM_TENANT_ID = '00000000-0000-0000-0000-000000000000';
