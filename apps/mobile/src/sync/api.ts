// SPDX-License-Identifier: AGPL-3.0-only
import { answerOf, createApiClient } from '@dawwen/api-client';
import type { Locale } from '@dawwen/i18n';
import type { SyncApi } from '@dawwen/sync/client';
import type { SessionManager } from '../auth/session';

export interface DeviceApi extends SyncApi {
  /** `devices.locale` of this device, for what the server sends to it. */
  setLocale: (locale: Locale) => Promise<void>;
}

/**
 * The routes of sync, with the access token of the session. A refusal that ends the session (`E_SESSION_REVOKED`) reaches
 * the session manager like from any route, so the sign-in screen shows.
 */
export function createDeviceApi(
  baseUrl: string,
  session: Pick<SessionManager, 'accessToken' | 'handleError'>,
  buildId: string,
): DeviceApi {
  const api = createApiClient({
    baseUrl,
    accessToken: () => session.accessToken(),
  });
  const params = { header: { 'X-Dawwen-Build': buildId } };
  const call = async <T>(request: Promise<T>): Promise<T> => {
    try {
      return await request;
    } catch (error) {
      await session.handleError(error);
      throw error;
    }
  };
  return {
    token: () => call(answerOf(api.GET('/v1/sync/token', { params }))),
    upload: async (request) =>
      (await call(answerOf(api.POST('/v1/sync/upload', { params, body: request })))).outcomes,
    setLocale: (locale) => call(answerOf(api.PATCH('/v1/devices/current', { body: { locale } }))),
  };
}
