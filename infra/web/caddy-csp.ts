// SPDX-License-Identifier: AGPL-3.0-only
// Prints the Caddyfile line that makes the `web` image send infra/web/csp.json for the servers of its build
// (infra/docker/Dockerfile, Caddyfile): `node infra/web/caddy-csp.ts > csp.caddy` with API_URL,
// POWERSYNC_URL and STORAGE_URL in the environment, and CSP_REPORT_URI only for the browser tests.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Csp, resolveCsp, type Servers, serializeCsp, withReportUri } from './csp.ts';

/** HTTPS, except on this computer: a policy must never name a server without encryption. */
function secureUrl(name: string, url: string): URL {
  const parsed = new URL(url);
  const isLocal = ['localhost', '127.0.0.1'].includes(parsed.hostname);
  if (!(parsed.protocol === 'https:' || (parsed.protocol === 'http:' && isLocal))) {
    throw new Error(`${name} must be an https:// address`);
  }
  return parsed;
}

/** The origin of `url`. */
function originOf(name: string, url: string | undefined): string {
  if (!url) throw new Error(`${name} is missing`);
  const { origin, pathname, search } = secureUrl(name, url);
  if (pathname !== '/' || search !== '') throw new Error(`${name} must be an origin, not ${url}`);
  return origin;
}

/** Where the stack of the browser tests collects violations (infra/compose/compose.e2e.yml); unset elsewhere. */
export function reportUriOf(env: Record<string, string | undefined>): string | undefined {
  const url = env['CSP_REPORT_URI'];
  return url ? secureUrl('CSP_REPORT_URI', url).href : undefined;
}

export function webServers(env: Record<string, string | undefined>): Servers {
  return {
    api: originOf('API_URL', env['API_URL']),
    sync: originOf('POWERSYNC_URL', env['POWERSYNC_URL']),
    storage: originOf('STORAGE_URL', env['STORAGE_URL']),
  };
}

/** A Caddyfile directive. Sources never contain `"`, so the value needs no escaping. */
export function caddyHeader(rules: Csp, servers: Servers, reportUri?: string): string {
  const policy = serializeCsp(withReportUri(resolveCsp(rules, servers), reportUri));
  if (policy.includes('"')) throw new Error('A source of the policy contains a quote');
  return `header Content-Security-Policy "${policy}"\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = resolve(import.meta.dirname, 'csp.json');
  const rules = JSON.parse(readFileSync(file, 'utf8')) as Csp;
  process.stdout.write(caddyHeader(rules, webServers(process.env), reportUriOf(process.env)));
}
