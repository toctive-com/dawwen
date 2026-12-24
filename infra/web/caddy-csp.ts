// SPDX-License-Identifier: AGPL-3.0-only
// Prints the Caddyfile line that makes the `web` image send infra/web/csp.json for the servers of its build
// (infra/docker/Dockerfile, Caddyfile): `node infra/web/caddy-csp.ts > csp.caddy` with API_URL,
// POWERSYNC_URL and STORAGE_URL in the environment.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Csp, resolveCsp, type Servers, serializeCsp } from './csp.ts';

/** The origin of `url`. HTTPS, except on this computer: a policy must never open a server without encryption. */
function originOf(name: string, url: string | undefined): string {
  if (!url) throw new Error(`${name} is missing`);
  const { protocol, hostname, origin, pathname, search } = new URL(url);
  const isLocal = ['localhost', '127.0.0.1'].includes(hostname);
  if (!(protocol === 'https:' || (protocol === 'http:' && isLocal))) {
    throw new Error(`${name} must be an https:// address`);
  }
  if (pathname !== '/' || search !== '') throw new Error(`${name} must be an origin, not ${url}`);
  return origin;
}

export function webServers(env: Record<string, string | undefined>): Servers {
  return {
    api: originOf('API_URL', env['API_URL']),
    sync: originOf('POWERSYNC_URL', env['POWERSYNC_URL']),
    storage: originOf('STORAGE_URL', env['STORAGE_URL']),
  };
}

/** A Caddyfile directive. Sources never contain `"`, so the value needs no escaping. */
export function caddyHeader(rules: Csp, servers: Servers): string {
  const policy = serializeCsp(resolveCsp(rules, servers));
  if (policy.includes('"')) throw new Error('A source of the policy contains a quote');
  return `header Content-Security-Policy "${policy}"\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = resolve(import.meta.dirname, 'csp.json');
  const rules = JSON.parse(readFileSync(file, 'utf8')) as Csp;
  process.stdout.write(caddyHeader(rules, webServers(process.env)));
}
