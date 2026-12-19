// SPDX-License-Identifier: AGPL-3.0-only
// Logs and traces that never contain what a user said or wrote (docs/observability.md).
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
export { nestLogger } from './nest.js';
export {
  startTracing,
  type Traced,
  type TracingOptions,
  withJobSpan,
  withProviderSpan,
  withSpan,
  withTraceparent,
} from './tracing.js';
