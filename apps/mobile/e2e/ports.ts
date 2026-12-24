// SPDX-License-Identifier: AGPL-3.0-only
// The addresses that `edge` of infra/compose/compose.e2e.yml publishes: other ports than those of `pnpm dev`, so both
// can run at once. HTTPS with a certificate of the stack, which playwright.config.ts accepts.
export const API = 'https://localhost:8090';
export const WEB = 'https://localhost:8091';
export const POWERSYNC = 'https://localhost:8092';
/** No service of the stack answers here: the browser tests do not reach the object store yet. */
export const STORAGE = 'https://localhost:8093';
/** Where the policy of the stack sends reports of violations: `csp-reports` of compose.e2e.yml, behind `edge`. */
export const CSP_REPORTS = `${WEB}/csp-report`;
