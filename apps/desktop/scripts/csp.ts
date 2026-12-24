// SPDX-License-Identifier: AGPL-3.0-only
// The rules of the web view come from infra/web/csp.json, the same source as for the web app (02-architecture §9.7).

export type Csp = Record<string, string[]>;

/** How the app talks to its own Rust side. */
const TAURI = ['ipc:', 'http://ipc.localhost'];

/**
 * The servers that the app may call. They differ only in the first part of their name (D-014). PowerSync streams over
 * a WebSocket (`transport: 'web-socket'`, SPIKE-01), and WebKit does not let an `http:` or `https:` source cover
 * `ws:` or `wss:`, so `{sync}` names both.
 */
function serversOf(apiUrl: string): Record<string, string[]> {
  const { protocol, host, hostname, origin } = new URL(apiUrl);
  const isSplit = protocol === 'https:' && host.startsWith('api.');
  const isLocal = protocol === 'http:' && ['localhost', '127.0.0.1'].includes(hostname);
  // Otherwise a wrong address would open every local port in a released app, or send data without encryption.
  if (!isSplit && !isLocal) {
    throw new Error('EXPO_PUBLIC_API_URL must look like https://api.example.com');
  }
  const server = (name: string) =>
    isSplit ? `https://${name}.${host.slice('api.'.length)}` : 'http://localhost:*';
  const sync = server('sync');
  return {
    '{api}': [origin],
    '{sync}': [sync, sync.replace(/^http/, 'ws')],
    '{storage}': [server('s3')],
  };
}

export function desktopCsp(web: Csp, apiUrl: string): Csp {
  const servers = serversOf(apiUrl);
  const csp: Csp = {};
  for (const [directive, sources] of Object.entries(web)) {
    const resolved = sources.flatMap((source) => servers[source] ?? [source]);
    const open = resolved.find((source) => source.includes('{'));
    if (open !== undefined) throw new Error(`infra/web/csp.json: unknown server ${open}`);
    csp[directive] = [...new Set(directive === 'connect-src' ? [...resolved, ...TAURI] : resolved)];
  }
  return csp;
}
