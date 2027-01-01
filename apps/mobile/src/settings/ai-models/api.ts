// SPDX-License-Identifier: AGPL-3.0-only
// The routes of Settings → AI models (F0.9, T0.9-06, T0.9-08): every task's chain, the models a task can use, a change,
// and "Try this model" on a stored sample. The configuration is server-side only and never synced, so each screen asks
// the server.
import { answerOf, createApiClient } from '@dawwen/api-client';
import { useState } from 'react';
import { API_URL } from '../../api-url';
import { useSessionManager } from '../../auth/provider';
import { tokenMode } from '../../auth/token-store';
import type { CatalogModel, Change, TaskConfig, TaskKey, TryResult, TrySample } from './model';

export interface AiModelsApi {
  config: () => Promise<TaskConfig[]>;
  /** Only what the task can use, each with its last eval score for the task. */
  models: (task: TaskKey) => Promise<CatalogModel[]>;
  /** 409 `E_MODEL_UNEVALUATED` until `confirm_unevaluated`; 422 `E_MODEL_CAPABILITY` or `E_MODEL_UNAVAILABLE`. */
  change: (change: Change) => Promise<TaskConfig>;
  /** The stored synthetic samples of a task (T0.9-08); none for a task that cannot be tried yet. */
  samples: (task: TaskKey) => Promise<TrySample[]>;
  /** Runs a sample with the current main model and `model`, side by side. 409 `E_BUDGET_CAPPED` at the cap. */
  tryModel: (request: {
    task_key: TaskKey;
    model: string;
    sample_id: string;
  }) => Promise<TryResult>;
}

export function createAiModelsApi({
  baseUrl,
  mode,
  accessToken,
  onError,
}: {
  baseUrl: string;
  mode: 'cookie' | 'body';
  accessToken: () => Promise<string>;
  /** Every refusal passes here first, so a revoked session signs out. */
  onError: (error: unknown) => Promise<void>;
}): AiModelsApi {
  const api = createApiClient({
    baseUrl,
    accessToken,
    ...(mode === 'cookie' ? { headers: { 'x-dawwen-client': 'web' } } : {}),
  });
  const call = async <T>(request: Promise<T>): Promise<T> => {
    try {
      return await request;
    } catch (error) {
      await onError(error);
      throw error;
    }
  };
  return {
    config: async () => (await call(answerOf(api.GET('/v1/ai/config')))).tasks,
    models: async (task) =>
      (await call(answerOf(api.GET('/v1/ai/models', { params: { query: { task } } })))).models,
    change: (body) => call(answerOf(api.PUT('/v1/ai/config', { body }))),
    samples: async (task) =>
      (await call(answerOf(api.GET('/v1/ai/samples', { params: { query: { task } } })))).samples,
    tryModel: (body) => call(answerOf(api.POST('/v1/ai/try', { body }))),
  };
}

export function useAiModelsApi(): AiModelsApi {
  const manager = useSessionManager();
  const [api] = useState(() =>
    createAiModelsApi({
      baseUrl: API_URL,
      mode: tokenMode(),
      accessToken: () => manager.accessToken(),
      onError: (error) => manager.handleError(error),
    }),
  );
  return api;
}
