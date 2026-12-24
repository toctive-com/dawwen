// SPDX-License-Identifier: AGPL-3.0-only
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from 'vitest';
import { caddyHeader, reportUriOf, webServers } from '../../infra/web/caddy-csp.ts';
import { type Csp, resolveCsp } from '../../infra/web/csp.ts';

const rules = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../../infra/web/csp.json'), 'utf8'),
) as Csp;

const production = {
  API_URL: 'https://api.example.com',
  POWERSYNC_URL: 'https://sync.example.com',
  STORAGE_URL: 'https://s3.example.com',
};

test('the web app may call only the servers of its build, and PowerSync also over a WebSocket', () => {
  const csp = resolveCsp(rules, webServers(production));
  expect(csp['connect-src']).toEqual([
    "'self'",
    'https://api.example.com',
    'https://sync.example.com',
    'wss://sync.example.com',
    'https://s3.example.com',
  ]);
  expect(csp['media-src']).toEqual(["'self'", 'blob:', 'https://s3.example.com']);
  expect(csp['script-src']).toEqual(["'self'", "'wasm-unsafe-eval'"]);
  expect(csp['worker-src']).toEqual(["'self'", 'blob:']);
});

test('the header line for the Caddyfile has every directive of csp.json', () => {
  const line = caddyHeader(rules, webServers(production));
  expect(line).toMatch(/^header Content-Security-Policy "default-src 'self'; script-src /);
  expect(line.endsWith(`frame-ancestors 'none'"\n`)).toBe(true);
  for (const directive of Object.keys(rules)) expect(line).toContain(`${directive} `);
});

test('the stack of the browser tests runs on this computer', () => {
  const servers = webServers({
    API_URL: 'https://localhost:8090',
    POWERSYNC_URL: 'https://localhost:8092/',
    STORAGE_URL: 'http://localhost:8093',
  });
  expect(resolveCsp(rules, servers)['connect-src']).toContain('wss://localhost:8092');
});

test.each([
  ['API_URL', 'http://api.example.com', 'https://'],
  ['POWERSYNC_URL', 'https://sync.example.com/stream', 'an origin'],
  ['STORAGE_URL', undefined, 'missing'],
])('%s=%s stops the build', (name, value, message) => {
  expect(() => webServers({ ...production, [name]: value })).toThrow(message);
});

test('an unknown server name stops the build', () => {
  expect(() => resolveCsp({ 'connect-src': ['{other}'] }, webServers(production))).toThrow(
    '{other}',
  );
});

test('production sends no reports: csp.json names no place for them', () => {
  expect(reportUriOf(production)).toBeUndefined();
  expect(caddyHeader(rules, webServers(production), reportUriOf(production))).not.toContain(
    'report-uri',
  );
});

test('the stack of the browser tests has every violation reported to its collector', () => {
  const env = { ...production, CSP_REPORT_URI: 'https://localhost:8091/csp-report' };
  expect(caddyHeader(rules, webServers(env), reportUriOf(env))).toContain(
    `; report-uri https://localhost:8091/csp-report"`,
  );
  expect(() => reportUriOf({ CSP_REPORT_URI: 'http://reports.example.com/' })).toThrow('https://');
});
