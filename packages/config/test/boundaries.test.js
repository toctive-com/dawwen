// SPDX-License-Identifier: AGPL-3.0-only
import { join } from 'node:path';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { afterAll, describe, expect, test } from 'vitest';
import { boundariesPlugin } from '../eslint/boundaries.js';
import { createWorkspace } from './fixture.js';

const workspace = createWorkspace();
afterAll(workspace.remove);

const linter = new Linter({ cwd: workspace.root });
const plugin = boundariesPlugin({ rootDir: workspace.root });

/**
 * @param {string} file
 * @param {string} code
 */
function lint(file, code) {
  return linter
    .verify(
      code,
      [
        {
          files: ['**/*.ts', '**/*.tsx', '**/*.js'],
          languageOptions: { parser: /** @type {any} */ (tseslint.parser) },
          plugins: { dawwen: plugin },
          rules: { 'dawwen/boundaries': 'error' },
        },
      ],
      { filename: join(workspace.root, file) },
    )
    .map(({ message }) => message);
}

describe('violations', () => {
  test.each([
    ['rule 1', 'packages/core/src/a.ts', "import '@dawwen/i18n';"],
    ['rule 1', 'packages/core/src/a.ts', "import type { A } from '@dawwen/db';"],
    ['rule 1', 'packages/core/src/a.ts', "import { map } from 'lodash';"],
    ['rule 2', 'packages/i18n/src/a.ts', "import { a } from '@dawwen/core';"],
    ['rule 2', 'packages/ui/src/a.tsx', "import { a, type B } from '@dawwen/core';"],
    ['rule 2', 'packages/ui/src/a.tsx', "import '@dawwen/api-client';"],
    ['rule 3', 'apps/mobile/app/index.tsx', "import { db } from '@dawwen/db';"],
    ['rule 3', 'apps/mobile/app/index.tsx', "import type { Db } from '@dawwen/db/schema';"],
    ['rule 3', 'apps/mobile/app/index.tsx', "export * from '@dawwen/ai';"],
    ['rule 3', 'apps/mobile/app/index.tsx', "export { a } from '@dawwen/ai';"],
    ['rule 3', 'apps/mobile/app/index.tsx', "const a = await import('@dawwen/ai');"],
    ['rule 3', 'apps/mobile/app/index.tsx', 'const a = await import(`@dawwen/ai`);'],
    ['rule 3', 'apps/mobile/app/index.tsx', "const a = require('@dawwen/ai');"],
    ['rule 3', 'apps/mobile/app/index.tsx', "type A = import('@dawwen/ai').A;"],
    ['rule 3', 'apps/mobile/app/index.tsx', "import a = require('@dawwen/ai');"],
    ['rule 3', 'apps/mobile/app/index.test.tsx', "import '@dawwen/db';"],
    ['rule 3', 'apps/mobile/app/index.tsx', "import '../../../packages/db/src/index.js';"],
    ['rule 3', 'apps/mobile/app/index.tsx', "import '@dawwen/sync/server';"],
    ['rule 3', 'apps/mobile/app/index.tsx', "import '@dawwen/agent-tools';"],
    ['rule 3', 'packages/ui/src/a.tsx', "import '@dawwen/db';"],
    ['rule 3', 'packages/sync/src/client/a.ts', "import '@dawwen/db';"],
    ['rule 4', 'packages/agent-tools/src/a.ts', "import '@dawwen/ai';"],
    ['rule 4', 'packages/agent-tools/src/schema/a.ts', "import '../executor.js';"],
    ['rule 5', 'packages/sync/src/shared.ts', "import '@dawwen/db';"],
    ['rule 5', 'packages/sync/src/client/a.ts', "import '../server/index.js';"],
    ['rule 6', 'apps/api/src/a.ts', "import '@dawwen/worker';"],
    ['rule 6', 'packages/db/src/a.ts', "import '@dawwen/api';"],
    ['sandbox rule', 'apps/sandbox/src/a.ts', "import '@dawwen/db';"],
    ['universal code rule', 'packages/core/src/a.ts', "import { readFile } from 'node:fs';"],
    ['universal code rule', 'packages/sync/src/client/a.ts', "import fs from 'fs';"],
  ])('[F0.1-AC2] %s: %s: %s', (rule, file, code) => {
    const messages = lint(file, code);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain(`Architecture ${rule}:`);
  });

  test('names the client-safe entry when there is one', () => {
    expect(lint('apps/mobile/app/a.ts', "import '@dawwen/agent-tools';")[0]).toContain(
      'use @dawwen/agent-tools/schema',
    );
  });

  test('a permitted package must still be imported by name', () => {
    expect(lint('apps/api/src/a.ts', "import '../../../packages/db/src/index.js';")).toEqual([
      'Import @dawwen/db by its package name, not by a relative path.',
    ]);
  });
});

test.each([
  ['packages/core/src/a.ts', "import { z } from 'zod'; import './b.js';"],
  ['packages/core/src/a.test.ts', "import { test } from 'vitest'; import 'node:fs';"],
  ['packages/core/src/a.test.ts', "import '@dawwen/testing';"],
  ['packages/ui/vitest.config.js', "import 'node:path';"],
  ['packages/i18n/src/a.ts', "import type { A } from '@dawwen/core';"],
  ['packages/ui/src/a.tsx', "import { type A } from '@dawwen/core'; import '@dawwen/i18n';"],
  ['packages/ui/src/a.tsx', "import { View } from 'react-native';"],
  ['apps/mobile/app/index.tsx', "import '@dawwen/sync/client'; import '@dawwen/core';"],
  ['apps/mobile/app/index.tsx', "import '@dawwen/agent-tools/schema';"],
  ['packages/agent-tools/src/a.ts', "import '@dawwen/db'; import './schema/index.js';"],
  ['packages/sync/src/server/a.ts', "import '@dawwen/db'; import '../client/index.js';"],
  ['packages/sync/src/client/a.ts', "import './b.js'; import '@dawwen/core';"],
  ['apps/api/src/a.ts', "import '@dawwen/db'; import '@dawwen/sync/server'; import 'node:fs';"],
  ['apps/sandbox/src/a.ts', "import '@dawwen/core'; import 'node:fs';"],
])('allows %s: %s', (file, code) => {
  expect(lint(file, code)).toEqual([]);
});
