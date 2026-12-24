// SPDX-License-Identifier: AGPL-3.0-only
import { answerOf, createApiClient } from '@dawwen/api-client';
import type { AuthApi } from './session';

/**
 * The sign-in routes. `cookie`: the web app, whose refresh token and request nonce are HttpOnly cookies of the API and
 * never reach this code. `body`: phones and the desktop app, which keep both themselves (02-architecture §4.2).
 */
export function createAuthApi(baseUrl: string, mode: 'cookie' | 'body'): AuthApi {
  const web = mode === 'cookie';
  const api = createApiClient({
    baseUrl,
    ...(web ? { headers: { 'x-dawwen-client': 'web' }, credentials: 'include' as const } : {}),
  });
  const tokenBody = (refreshToken: string | undefined) =>
    web || refreshToken === undefined ? {} : { refresh_token: refreshToken };
  return {
    requestLink: (email) => answerOf(api.POST('/v1/auth/magic-link', { body: { email } })),
    verify: ({ nonce, ...input }) =>
      answerOf(
        api.POST('/v1/auth/magic-link/verify', {
          // The web app's nonce is its cookie.
          body: { ...input, ...(web || nonce === undefined ? {} : { nonce }) },
        }),
      ),
    passkeyOptions: () => answerOf(api.POST('/v1/auth/passkey/authenticate/options')),
    passkeySignIn: (body) => answerOf(api.POST('/v1/auth/passkey/authenticate/verify', { body })),
    refresh: (refreshToken) =>
      answerOf(api.POST('/v1/auth/refresh', { body: tokenBody(refreshToken) })),
    logout: async (refreshToken) => {
      await answerOf(api.POST('/v1/auth/logout', { body: tokenBody(refreshToken) }));
    },
  };
}
