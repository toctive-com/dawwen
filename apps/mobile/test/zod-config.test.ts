// SPDX-License-Identifier: AGPL-3.0-only
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';

const root = resolve(__dirname, '..');

test('zod never tries `new Function`, which the security policy of the app refuses', async () => {
  await import('../src/zod-config');
  expect(z.config().jitless).toBe(true);
});

test('the entry of the app sets it before any other module, routes and schemas included', () => {
  const { main } = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as {
    main: string;
  };
  const imports = [...readFileSync(resolve(root, main), 'utf8').matchAll(/^import '([^']+)';$/gm)];
  expect(imports.map(([, module]) => module)).toEqual([
    './src/zod-config',
    './src/web-crypto',
    'expo-router/entry',
  ]);
});
