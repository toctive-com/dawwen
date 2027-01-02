// SPDX-License-Identifier: AGPL-3.0-only
// Typed client of the API. `schema.gen.ts` is generated from the API with `pnpm api-client`.
export {
  answerOf,
  type ApiClient,
  type ApiClientOptions,
  createApiClient,
  RequestError,
} from './client.js';
export {
  applyClientAction,
  type ClientActionHandlers,
  type ClientActionResult,
} from './client-action.js';
export type { components, paths } from './schema.gen.js';
