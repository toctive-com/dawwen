// SPDX-License-Identifier: AGPL-3.0-only
// Keeps the hand-written wiring between packages consistent.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, test } from 'vitest';

interface Manifest {
  name: string;
  license?: string;
  exports?: Record<string, Record<string, string>>;
  dependencies?: Record<string, string>;
}
interface BuildConfig {
  references?: { path: string }[];
}

const root = resolve(import.meta.dirname, '../..');
const packagesDir = join(root, 'packages');
const readJson = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));
const buildFile = (dir: string) => join(packagesDir, dir, 'tsconfig.build.json');

const libraries = readdirSync(packagesDir)
  .filter((dir) => existsSync(buildFile(dir)))
  .map((dir) => ({
    dir,
    manifest: readJson(join(packagesDir, dir, 'package.json')) as Manifest,
    references: ((readJson(buildFile(dir)) as BuildConfig).references ?? []).map(({ path }) =>
      resolve(packagesDir, dir, path),
    ),
  }));

test('the root tsconfig builds every library', () => {
  const solution = readJson(join(root, 'tsconfig.json')) as BuildConfig;
  expect(solution.references?.map(({ path }) => resolve(root, path)).sort()).toEqual(
    libraries.map(({ dir }) => buildFile(dir)).sort(),
  );
});

test.each(libraries)('$dir: project references match its dependencies', (library) => {
  const dependencies = Object.keys(library.manifest.dependencies ?? {});
  const expected = libraries
    .filter(({ manifest }) => dependencies.includes(manifest.name))
    .map(({ dir }) => buildFile(dir));
  expect(library.references.sort()).toEqual(expected.sort());
});

test.each(libraries)('$dir: every export points to the build of an existing source', (library) => {
  const entries = Object.values(library.manifest.exports ?? {});
  expect(entries.length).toBeGreaterThan(0);
  for (const entry of entries) {
    const source = entry['@dawwen/source'] ?? '';
    expect(existsSync(join(packagesDir, library.dir, source)), source).toBe(true);
    const built = source.replace('./src/', './dist/').replace(/\.tsx?$/, '');
    expect(entry).toMatchObject({ types: `${built}.d.ts`, default: `${built}.js` });
  }
});
