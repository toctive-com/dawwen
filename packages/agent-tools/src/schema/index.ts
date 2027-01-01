// SPDX-License-Identifier: AGPL-3.0-only
// Client-safe entry: tool names, zod inputs and risk levels, for confirmations and previews.
export { type Catalog, catalogOf, TOOL_SCHEMAS } from './catalog.js';
export {
  type AnyToolSchema,
  defineToolSchema,
  type PreviewContext,
  type PreviewLocale,
  riskOf,
  type RiskContext,
  TOOL_SCOPES,
  type ToolInput,
  type ToolSchema,
  type ToolScope,
} from './define.js';
export {
  BULK_THRESHOLD,
  bulkAbove,
  isRisk,
  maxRisk,
  type Risk,
  RISKS,
  TIER_OF_RISK,
} from './risk.js';
