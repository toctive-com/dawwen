// SPDX-License-Identifier: AGPL-3.0-only
// The rules of the web view come from infra/web/csp.json, the same source as for the web app (02-architecture §9.7).
import { type Csp, resolveCsp, type Servers } from '../../../infra/web/csp.ts';

export type { Csp };

/** How the app talks to its own Rust side. */
const TAURI = ['ipc:', 'http://ipc.localhost'];

/** The servers that the app may call. They differ only in the first part of their name (D-014). */
function serversOf(apiUrl: string): Servers {
  const { protocol, host, hostname, origin } = new URL(apiUrl);
  const isSplit = protocol === 'https:' && host.startsWith('api.');
  const isLocal = protocol === 'http:' && ['localhost', '127.0.0.1'].includes(hostname);
  // Otherwise a wrong address would open every local port in a released app, or send data without encryption.
  if (!isSplit && !isLocal) {
    throw new Error('EXPO_PUBLIC_API_URL must look like https://api.example.com');
  }
  const server = (name: string) =>
    isSplit ? `https://${name}.${host.slice('api.'.length)}` : 'http://localhost:*';
  return { api: origin, sync: server('sync'), storage: server('s3') };
}

export function desktopCsp(web: Csp, apiUrl: string): Csp {
  const csp = resolveCsp(web, serversOf(apiUrl));
  csp['connect-src'] = [...new Set([...(csp['connect-src'] ?? []), ...TAURI])];
  return csp;
}
