// SPDX-License-Identifier: AGPL-3.0-only
// The routes of the speech providers section (F0.9, T0.9-09). A key goes to the server and never comes back: no answer
// holds it, and this module keeps no copy.
import { answerOf, type components, createApiClient } from '@dawwen/api-client';
import { useState } from 'react';
import { API_URL } from '../../api-url';
import { useSessionManager } from '../../auth/provider';
import { tokenMode } from '../../auth/token-store';

export type SpeechProvider = components['schemas']['SpeechProvider_Output'];
export type SpeechProviderId = SpeechProvider['provider'];
export type SpeechProviderList = components['schemas']['SpeechProviderList_Output'];
export type SpeechTest = components['schemas']['SpeechTest_Output'];

export interface SpeechApi {
  list: () => Promise<SpeechProviderList>;
  change: (
    provider: SpeechProviderId,
    change: { enabled: boolean; region?: string | null },
  ) => Promise<SpeechProvider>;
  setKey: (provider: SpeechProviderId, key: string) => Promise<SpeechProvider>;
  removeKey: (provider: SpeechProviderId) => Promise<SpeechProvider>;
  test: (provider: SpeechProviderId) => Promise<SpeechTest>;
}

export function createSpeechApi({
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
}): SpeechApi {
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
  const path = (provider: SpeechProviderId) => ({ params: { path: { provider } } });
  return {
    list: () => call(answerOf(api.GET('/v1/ai/speech-providers'))),
    change: (provider, body) =>
      call(answerOf(api.PUT('/v1/ai/speech-providers/{provider}', { ...path(provider), body }))),
    setKey: (provider, key) =>
      call(
        answerOf(
          api.PUT('/v1/ai/speech-providers/{provider}/key', { ...path(provider), body: { key } }),
        ),
      ),
    removeKey: (provider) =>
      call(answerOf(api.DELETE('/v1/ai/speech-providers/{provider}/key', path(provider)))),
    test: (provider) =>
      call(answerOf(api.POST('/v1/ai/speech-providers/{provider}/test', path(provider)))),
  };
}

export function useSpeechApi(): SpeechApi {
  const manager = useSessionManager();
  const [api] = useState(() =>
    createSpeechApi({
      baseUrl: API_URL,
      mode: tokenMode(),
      accessToken: () => manager.accessToken(),
      onError: (error) => manager.handleError(error),
    }),
  );
  return api;
}
