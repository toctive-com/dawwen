// SPDX-License-Identifier: AGPL-3.0-only
import { cruise } from 'dependency-cruiser';
import { onTestFinished, expect, test } from 'vitest';
import { dependencyCruiser } from '../boundaries/dependency-cruiser.js';
import { createWorkspace } from './fixture.js';

/** @param {Record<string, string>} files */
async function violations(files) {
  const workspace = createWorkspace(files);
  onTestFinished(workspace.remove);
  const { options, ...ruleSet } = dependencyCruiser({ rootDir: workspace.root });
  const { enhancedResolveOptions, ...cruiseOptions } = options ?? {};
  const { output } = await cruise(
    ['apps', 'packages'],
    { ...cruiseOptions, ruleSet, validate: true },
    enhancedResolveOptions,
  );
  if (typeof output === 'string') throw new Error('expected a cruise result object');
  return output.summary.violations.map(({ rule, from, to }) => `${rule.name}: ${from} -> ${to}`);
}

test('a clean graph passes', async () => {
  expect(
    await violations({
      'apps/mobile/src/index.ts': "import '@dawwen/sync/client';",
      'packages/sync/src/client/index.ts': "import '@dawwen/core';",
      'packages/sync/src/server/index.ts': "import '@dawwen/db';",
    }),
  ).toEqual([]);
});

test('reports cycles between packages', async () => {
  const found = await violations({
    'packages/db/src/index.ts': "import '@dawwen/ai';",
    'packages/ai/src/index.ts': "import '@dawwen/db';",
  });
  // Each cycle is reported once, from either end.
  expect(found).toHaveLength(1);
  expect(found[0]).toMatch(/^no-circular: packages\/(db|ai)\//);
});

test('reports an app that imports another app', async () => {
  expect(await violations({ 'apps/api/src/index.ts': "import '@dawwen/worker';" })).toEqual([
    'no-import-of-apps: apps/api/src/index.ts -> apps/worker/src/index.ts',
  ]);
});

test('reports server code reached through an unmarked package', async () => {
  const found = await violations({
    'apps/mobile/src/index.ts': "import '@dawwen/api-client';",
    'packages/api-client/src/index.ts': "import '@dawwen/db';",
  });
  expect(found).toEqual([
    'client-reaches-server: apps/mobile/src/index.ts -> packages/db/src/index.ts',
  ]);
});

test('a client test may use @dawwen/testing although that reaches server code', async () => {
  expect(
    await violations({
      'apps/mobile/src/a.test.ts': "import '@dawwen/testing';",
      'packages/testing/src/index.ts': "import '@dawwen/db';",
    }),
  ).toEqual([]);
});

test('a source folder called "build" is checked, build output is not', async () => {
  expect(
    await violations({
      'apps/mobile/app/build/a.ts': "import '@dawwen/db';",
      'apps/mobile/dist/a.ts': "import '@dawwen/db';",
    }),
  ).toEqual(['client-reaches-server: apps/mobile/app/build/a.ts -> packages/db/src/index.ts']);
});
