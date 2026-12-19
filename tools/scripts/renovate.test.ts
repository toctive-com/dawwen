// SPDX-License-Identifier: AGPL-3.0-only
// Renovate does not know which catalog entries are devDependencies or belong to the Expo SDK, so its configuration
// lists them by name. These tests fail when a list no longer matches the workspace.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, matchesGlob, resolve } from 'node:path';
import { expect, test } from 'vitest';

interface Rule {
  automerge?: boolean;
  enabled?: boolean;
  matchUpdateTypes?: string[];
  matchPackageNames?: string[];
}
interface Manifest {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

const root = resolve(import.meta.dirname, '../..');
const readJson = (path: string): unknown => JSON.parse(readFileSync(join(root, path), 'utf8'));
const { packageRules } = readJson('.github/renovate.json') as { packageRules: Rule[] };
const manifests = ['apps', 'packages', 'tools']
  .flatMap((kind) => readdirSync(join(root, kind)).map((dir) => join(kind, dir, 'package.json')))
  .filter((path) => existsSync(join(root, path)))
  .concat('package.json')
  .map((path) => readJson(path) as Manifest);

test('only packages that are devDependencies everywhere merge by themselves', () => {
  const automerged = packageRules.filter(({ automerge }) => automerge);
  const names = automerged.flatMap(({ matchPackageNames }) => matchPackageNames ?? []);
  const shipped = new Set(manifests.flatMap(({ dependencies }) => Object.keys(dependencies ?? {})));
  const development = new Set(
    manifests.flatMap(({ devDependencies }) => Object.keys(devDependencies ?? {})),
  );
  expect(names.length).toBeGreaterThan(0);
  expect(names.filter((name) => shipped.has(name) || !development.has(name))).toEqual([]);
  // A rule without names would match every package.
  for (const rule of automerged) {
    expect(rule.matchPackageNames).toBeDefined();
    expect(rule.matchUpdateTypes).toEqual(['patch']);
  }
});

test('Renovate leaves the versions that the Expo SDK chooses alone', () => {
  const sdk = readJson('apps/mobile/node_modules/expo/bundledNativeModules.json') as object;
  const { dependencies, devDependencies } = readJson('apps/mobile/package.json') as Manifest;
  const chosen = Object.keys({ ...dependencies, ...devDependencies }).filter((name) => name in sdk);
  const matches = (rules: Rule[], name: string) =>
    rules.some(({ matchPackageNames }) =>
      matchPackageNames?.some((glob) => matchesGlob(name, glob)),
    );
  const disabled = packageRules.filter(({ enabled }) => enabled === false);
  const always = disabled.filter(({ matchUpdateTypes }) => matchUpdateTypes === undefined);
  // Expo's own packages take updates within the SDK.
  const isExpo = (name: string) => /expo/.test(name);

  expect(chosen).toContain('react-native');
  expect(chosen.filter((name) => !matches(isExpo(name) ? disabled : always, name))).toEqual([]);
});
