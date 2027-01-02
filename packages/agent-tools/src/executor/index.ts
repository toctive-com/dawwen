// SPDX-License-Identifier: AGPL-3.0-only
export {
  executeToolCall,
  type ExecutorDependencies,
  type ToolCallRequest,
  type TurnContext,
} from './execute.js';
export {
  AGENT_WRITE_LIMITS,
  type AgentChannel,
  type Approval,
  type TurnPolicy,
  type WriteLimits,
} from './gates.js';
export {
  type EntityRef,
  entityRef,
  type HandleMap,
  memoryHandleMap,
  resolveHandles,
  withHandles,
} from './handles.js';
export { argsHashOf, type CallPosition, idempotencyKeyOf, toolCallIdOf } from './keys.js';
export {
  type Escalation,
  ESCALATIONS,
  MODEL_ERROR_CODES,
  type ModelError,
  type ModelErrorCode,
  modelResultOf,
  type ToolCallOutcome,
} from './outcome.js';
