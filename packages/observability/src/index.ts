// SPDX-License-Identifier: AGPL-3.0-only
// Logs, traces and metrics that never contain what a user said or wrote (docs/observability.md).
export { logCrashes } from './crash.js';
export { type Field, type Fields, safeError, safeFields, scrubText } from './fields.js';
export { observeRequests } from './http.js';
export {
  createLogger,
  LOG_LEVELS,
  type Logger,
  type LoggerOptions,
  type LogLevel,
  withLogFields,
} from './logger.js';
export { measure, observeQueues, type Outcome, type QueueState } from './metrics.js';
export { nestLogger } from './nest.js';
export { startTelemetry, type TelemetryOptions } from './telemetry.js';
export {
  attributesOf,
  failSpan,
  type Traced,
  withJobSpan,
  withProviderSpan,
  withSpan,
  withStageSpan,
  withTraceparent,
} from './tracing.js';
