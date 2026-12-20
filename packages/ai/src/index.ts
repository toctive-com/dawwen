// SPDX-License-Identifier: AGPL-3.0-only
// AI providers, the per-task model registry and cost accounting.
export { type CatalogCache, startCatalogCache } from './catalog/cache.js';
export { fetchCatalog } from './catalog/openrouter.js';
export { readSnapshot, seedCatalog, type Snapshot, syncCatalog } from './catalog/store.js';
export { TASK_KEYS, type TaskKey, TASKS } from './registry/defaults.js';
export { type Overrides, parseAiEnv } from './registry/env.js';
export { type Override, overrideSchema, type Routing } from './registry/override.js';
export {
  type Layers,
  type OverrideSource,
  type Resolution,
  type ResolvedTask,
  type ResolveOptions,
  type ResolveProblem,
  resolveTask,
  whyNot,
} from './registry/resolve.js';
export { readTenantOverride, type TenantOverride } from './registry/tenant.js';
export * from './registry/types.js';
