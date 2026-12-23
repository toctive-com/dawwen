// SPDX-License-Identifier: AGPL-3.0-only
// Which pages may call the API from a browser (02-architecture §4.1). Phones send no Origin and are not affected.
import type { FastifyCorsOptions, FastifyCorsOptionsDelegate } from '@fastify/cors';

/** The web views of the desktop app: macOS and Linux, then Windows. They use bearer tokens, never the cookie. */
export const DESKTOP_ORIGINS: readonly string[] = [
  'tauri://localhost',
  'http://tauri.localhost',
  'https://tauri.localhost',
];

const COMMON: FastifyCorsOptions = {
  methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'],
  allowedHeaders: [
    'Authorization',
    'Content-Type',
    'Idempotency-Key',
    'X-Dawwen-Client',
    'X-Dawwen-Build',
    'traceparent',
    'tracestate',
  ],
  exposedHeaders: ['Retry-After', 'X-Request-Id'],
  maxAge: 600,
};

/**
 * The web app may send cookies, for its refresh token; the desktop app may call without them. Every other origin gets no
 * CORS header, so its browser refuses the answer and a preflight fails.
 */
export function corsOf(webOrigin: string): FastifyCorsOptionsDelegate {
  return (request, done) => {
    const origin = request.headers.origin;
    if (origin === webOrigin) {
      done(null, { ...COMMON, origin: webOrigin, credentials: true });
    } else if (origin !== undefined && DESKTOP_ORIGINS.includes(origin)) {
      done(null, { ...COMMON, origin, credentials: false });
    } else {
      done(null, { origin: false });
    }
  };
}
