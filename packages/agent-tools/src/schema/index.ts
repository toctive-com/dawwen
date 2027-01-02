// SPDX-License-Identifier: AGPL-3.0-only
// Client-safe entry: tool names, zod inputs and risk levels, for confirmations and previews.
export { type Catalog, catalogOf, TOOL_SCHEMAS } from './catalog.js';
export {
  type AnyToolSchema,
  defineToolSchema,
  type FeatureId,
  type MilestoneId,
  type PreviewContext,
  type PreviewLocale,
  riskOf,
  type RiskContext,
  TOOL_SCOPES,
  type ToolInput,
  type ToolSchema,
  type ToolScope,
} from './define.js';
export { HANDLE, HANDLE_KINDS, type HandleKind, handleOf, handlePatternOf } from './handle.js';
export {
  BULK_THRESHOLD,
  bulkAbove,
  isRisk,
  maxRisk,
  type Risk,
  RISKS,
  TIER_OF_RISK,
} from './risk.js';
export {
  MIXED_GROUP_WRITERS,
  T4_COMMANDS,
  T4_SETTINGS_COLUMNS,
  T4_SETTINGS_FIELDS,
  T4_TABLES,
  t4ReasonOf,
  t4ToolsIn,
  type ToolLike,
} from './forbidden.js';
