// SPDX-License-Identifier: AGPL-3.0-only
// The images keep, of our own packages, only what the code reads at run time (infra/docker/Dockerfile). A file read at
// run time but pruned from the image fails only in the images, as `loadPrompt` did in the browser tests of T0.9-08.
import { existsSync, readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { PROMPTS_DIR } from '@dawwen/ai';
import { expect, test } from 'vitest';

const root = resolve(import.meta.dirname, '../..');
const dockerfile = readFileSync(resolve(root, 'infra/docker/Dockerfile'), 'utf8');

/** The names that the pruning `find … ! -name <name> …` keeps in each package directory. */
const kept = new Set([...dockerfile.matchAll(/! -name ([\w.-]+)/g)].map(([, name = '']) => name));

test('the pruning of the images keeps the compiled files, the migrations, the AI catalog and the prompts', () => {
  expect([...kept].sort()).toEqual(
    [
      'catalog.snapshot.json',
      'dist',
      'migrations',
      'node_modules',
      'package.json',
      'prompts',
    ].sort(),
  );
});

test('the prompt files that loadPrompt reads lie in a kept directory of packages/ai', () => {
  const [top = ''] = relative(resolve(root, 'packages/ai'), PROMPTS_DIR).split(/[\\/]/);
  expect(existsSync(PROMPTS_DIR)).toBe(true);
  expect(kept.has(top)).toBe(true);
});
