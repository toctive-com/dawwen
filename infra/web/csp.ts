// SPDX-License-Identifier: AGPL-3.0-only
// The rules of csp.json for the servers of one build. The web image (caddy-csp.ts) and the desktop app
// (apps/desktop/scripts/csp.ts) use the same rules (02-architecture §9.7); only the servers differ.

export type Csp = Record<string, string[]>;

/** What `{api}`, `{sync}` and `{storage}` of csp.json stand for: an origin, or a source like `http://localhost:*`. */
export interface Servers {
  api: string;
  sync: string;
  storage: string;
}

/**
 * The WebSocket twin of an HTTP source. The web and desktop apps stream from PowerSync over a WebSocket (SPIKE-01,
 * docs/sync.md) and ask it for write checkpoints over HTTP(S), so `connect-src` needs both. WebKit (Safari and the
 * desktop app's web view) does not let an `http:` or `https:` source cover `ws:` or `wss:`, so the policy names it.
 */
const webSocketOf = (source: string) => source.replace(/^http(s?):/, 'ws$1:');

export function resolveCsp(rules: Csp, servers: Servers): Csp {
  const csp: Csp = {};
  for (const [directive, sources] of Object.entries(rules)) {
    const named: Record<string, string[]> = {
      '{api}': [servers.api],
      '{sync}':
        directive === 'connect-src' ? [servers.sync, webSocketOf(servers.sync)] : [servers.sync],
      '{storage}': [servers.storage],
    };
    const resolved = sources.flatMap((source) => named[source] ?? [source]);
    const open = resolved.find((source) => source.includes('{'));
    if (open !== undefined) throw new Error(`infra/web/csp.json: unknown server ${open}`);
    csp[directive] = [...new Set(resolved)];
  }
  return csp;
}

/**
 * Adds where browsers send a report of each violation, also one inside a worker, which no page hears. Only the stack of
 * the browser tests sets it (T0.7-28); production has no collector, so csp.json names none.
 */
export function withReportUri(csp: Csp, uri: string | undefined): Csp {
  return uri ? { ...csp, 'report-uri': [uri] } : csp;
}

/** The value of a `Content-Security-Policy` header. */
export function serializeCsp(csp: Csp): string {
  return Object.entries(csp)
    .map(([directive, sources]) => [directive, ...sources].join(' '))
    .join('; ');
}
