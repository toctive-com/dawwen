// SPDX-License-Identifier: AGPL-3.0-only
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, test } from 'vitest';

interface TauriConfig {
  identifier: string;
  build: { frontendDist: string };
  app: { security: { csp: string; capabilities: string[] } };
}
interface Capability {
  identifier: string;
  permissions: string[];
}

const tauriDir = resolve(import.meta.dirname, '../src-tauri');
const readJson = (path: string): unknown => JSON.parse(readFileSync(join(tauriDir, path), 'utf8'));
const config = readJson('tauri.conf.json') as TauriConfig;

test('loads the web export of apps/mobile', () => {
  expect(config.identifier).toBe('com.toctive.dawwen');
  expect(resolve(tauriDir, config.build.frontendDist)).toBe(
    resolve(import.meta.dirname, '../../mobile/dist'),
  );
});

test('scripts come only from the bundle', () => {
  expect(config.app.security.csp).toContain("script-src 'self';");
});

test('capabilities are listed explicitly and grant no shell access or wildcards', () => {
  const capabilities = readdirSync(join(tauriDir, 'capabilities')).map(
    (file) => readJson(join('capabilities', file)) as Capability,
  );
  expect(config.app.security.capabilities).toEqual(capabilities.map((c) => c.identifier));
  for (const permission of capabilities.flatMap((c) => c.permissions)) {
    expect(permission).not.toMatch(/\*|^shell:/);
  }
});
