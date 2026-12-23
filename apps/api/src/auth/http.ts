// SPDX-License-Identifier: AGPL-3.0-only
// How tokens travel (02-architecture §4.2): the web app keeps its refresh token in a host-only cookie; native apps and
// the desktop app keep it themselves and send it in the body.
import { ApiError } from '../problem/api-error.js';
import type { Requester, SessionTokens } from './sessions.js';

export const REFRESH_COOKIE = '__Host-dawwen_rt';
export const CLIENT_HEADER = 'x-dawwen-client';

/** The parts of Fastify's request and reply that sign-in uses. */
export interface HttpRequest {
  ip: string;
  headers: Record<string, string | string[] | undefined>;
}
export interface HttpReply {
  header(name: string, value: string): unknown;
}

const header = (request: HttpRequest, name: string): string | undefined => {
  const value = request.headers[name];
  return Array.isArray(value) ? value[0] : value;
};

export const requesterOf = (request: HttpRequest): Requester => ({
  ip: request.ip,
  userAgent: header(request, 'user-agent'),
});

export const isWebClient = (request: HttpRequest): boolean =>
  header(request, CLIENT_HEADER) === 'web';

export function readCookie(request: HttpRequest, name: string): string | undefined {
  for (const part of (header(request, 'cookie') ?? '').split(';')) {
    const at = part.indexOf('=');
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim() || undefined;
  }
  return undefined;
}

/** `__Host-` makes the browser refuse it without `Secure`, with a `Domain` or with another `Path`. */
export function setCookie(
  reply: HttpReply,
  name: string,
  value: string,
  maxAgeSeconds: number,
): void {
  reply.header(
    'set-cookie',
    `${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSeconds}`,
  );
}

/**
 * The refresh token of a request, and whether it came in the cookie. The cookie counts only without a body token, from
 * the web origin and with `X-Dawwen-Client: web`, which a foreign page cannot send without a preflight that it fails.
 */
export function refreshTokenOf(
  request: HttpRequest,
  bodyToken: string | undefined,
  webOrigin: string,
): { token: string; cookie: boolean } {
  if (bodyToken) return { token: bodyToken, cookie: false };
  const token = readCookie(request, REFRESH_COOKIE);
  if (!token) throw new ApiError('E_UNAUTHENTICATED');
  if (header(request, 'origin') !== webOrigin || !isWebClient(request)) {
    throw new ApiError('E_FORBIDDEN');
  }
  return { token, cookie: true };
}

/** Puts the refresh token where the client keeps it. The web app never sees it. */
export function deliver(
  reply: HttpReply,
  tokens: SessionTokens,
  cookie: boolean,
  maxAgeSeconds: number,
): Omit<SessionTokens, 'refresh_token'> & { refresh_token?: string } {
  if (!cookie) return tokens;
  const { refresh_token, ...rest } = tokens;
  setCookie(reply, REFRESH_COOKIE, refresh_token, maxAgeSeconds);
  return rest;
}
