// SPDX-License-Identifier: AGPL-3.0-only
// Pure domain. No I/O, no environment access, and the clock is always injected.
export * from './commands/index.js';
export { type DeepLink, parseDeepLink } from './deep-link.js';
export { EnvError, parseEnv } from './env.js';
export { ERROR_CODES, type ErrorCode } from './errors.js';
export * from './enums.js';
export { type Problem, problemSchema } from './problem.js';
export { createIdGenerator, type IdSource } from './ids.js';
export { instantSchema } from './instant.js';
export * from './lexicon/index.js';
export { SYSTEM_TENANT_ID } from './tenancy.js';
export { updateSettings } from './settings/update.js';
export {
  type GroupPatch,
  type GroupSettings,
  mergeSettings,
  readSettings,
  SETTINGS_GROUPS,
  type SettingsGroup,
} from './settings/groups.js';
