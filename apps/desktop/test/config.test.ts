// SPDX-License-Identifier: AGPL-3.0-only
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from 'vitest';
import { type Csp, desktopCsp } from '../scripts/csp.ts';

interface TauriConfig {
  identifier: string;
  build: { frontendDist: string };
  app: { security: { csp: Csp } };
}

const tauriDir = resolve(import.meta.dirname, '../src-tauri');
const readJson = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));
const config = readJson(resolve(tauriDir, 'tauri.conf.json')) as TauriConfig;
const web = readJson(resolve(import.meta.dirname, '../../../infra/web/csp.json')) as Csp;

test('loads the web export of apps/mobile', () => {
  expect(config.identifier).toBe('com.toctive.dawwen');
  expect(resolve(tauriDir, config.build.frontendDist)).toBe(
    resolve(import.meta.dirname, '../../mobile/dist'),
  );
});

test('the config has the rules of the web app, for a local server', () => {
  expect(config.app.security.csp).toEqual(desktopCsp(web, 'http://localhost:8080'));
});

test('a build may call only the servers of its environment', () => {
  const csp = desktopCsp(web, 'https://api.example.com');
  expect(csp['connect-src']).toEqual([
    "'self'",
    'https://api.example.com',
    'https://sync.example.com',
    'wss://sync.example.com',
    'https://s3.example.com',
    'ipc:',
    'http://ipc.localhost',
  ]);
  expect(csp['media-src']).toEqual(["'self'", 'blob:', 'https://s3.example.com']);
  expect(csp['script-src']).toEqual(["'self'", "'wasm-unsafe-eval'"]);
});

test.each(['https://example.com/api', 'http://example.com', 'http://api.example.com'])(
  'the address %s stops the build',
  (address) => {
    expect(() => desktopCsp(web, address)).toThrow('EXPO_PUBLIC_API_URL');
  },
);

test('an unknown server name stops the build', () => {
  expect(() => desktopCsp({ 'connect-src': ['{other}'] }, 'https://api.example.com')).toThrow(
    '{other}',
  );
});
