// SPDX-License-Identifier: AGPL-3.0-only
// The outbound HTTP guard (02 §9.5 "Outbound HTTP policy", T4.3-16): import as `@dawwen/integrations/http`.
export * from './errors.js';
export { checkHost, checkUrl, isPublicAddress, type CheckedHost } from './policy.js';
export * from './safe-fetch.js';
