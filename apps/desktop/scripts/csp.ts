// SPDX-License-Identifier: AGPL-3.0-only
// The rules of the web view come from infra/web/csp.json, which the web app uses too (02-architecture §9.7).

export type Csp = Record<string, string[]>;

/** How the app talks to its own Rust side. */
const TAURI = ['ipc:', 'http://ipc.localhost'];

/** The servers that the app may call. They differ only in the first part of their name (D-014). */
function serversOf(apiUrl: string): Record<string, string> {
  const { protocol, host, origin } = new URL(apiUrl);
  const isSplit = host.startsWith('api.');
  // Otherwise a wrong address would open every local port in a released app.
  if (!isSplit && protocol !== 'http:') {
    throw new Error('EXPO_PUBLIC_API_URL must look like https://api.example.com');
  }
  const server = (name: string) =>
    isSplit ? `${protocol}//${name}.${host.slice('api.'.length)}` : 'http://localhost:*';
  return { '{api}': origin, '{sync}': server('sync'), '{storage}': server('s3') };
}

export function desktopCsp(web: Csp, apiUrl: string): Csp {
  const servers = serversOf(apiUrl);
  const csp: Csp = {};
  for (const [directive, sources] of Object.entries(web)) {
    const resolved = sources.map((source) => servers[source] ?? source);
    const open = resolved.find((source) => source.includes('{'));
    if (open !== undefined) throw new Error(`infra/web/csp.json: unknown server ${open}`);
    csp[directive] = [...new Set(directive === 'connect-src' ? [...resolved, ...TAURI] : resolved)];
  }
  return csp;
}
