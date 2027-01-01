// SPDX-License-Identifier: AGPL-3.0-only
// The rules of the desktop release for the updater (T0.7-10, 06-quality §6.3 and §7), read from desktop.yml: which job
// holds the private updater key, what runs next to it, and what may change a channel.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from 'vitest';
import { parse } from 'yaml';

interface Step {
  name?: string;
  uses?: string;
  run?: string;
  if?: string;
  env?: Record<string, string>;
  with?: Record<string, unknown>;
}
interface Job {
  if?: string;
  needs?: string | string[];
  uses?: string;
  environment?: string;
  permissions?: Record<string, string>;
  steps?: Step[];
}
interface Workflow {
  on: Record<string, unknown>;
  jobs: Record<string, Job>;
}

const read = (name: string) =>
  parse(
    readFileSync(resolve(import.meta.dirname, '../../.github/workflows', name), 'utf8'),
  ) as Workflow;
const desktop = read('desktop.yml');
const jobs = desktop.jobs;
const job = (name: string): Job => {
  const found = jobs[name];
  if (!found) throw new Error(`desktop.yml has no job ${name}`);
  return found;
};
const text = (value: unknown): string => JSON.stringify(value) ?? '';

test('[T0.7-10] only the sign job holds the updater key, in the environment desktop-release', () => {
  const holders = Object.entries(jobs)
    .filter(([, { steps }]) => text(steps).includes('TAURI_SIGNING_PRIVATE_KEY'))
    .map(([name]) => name);
  expect(holders).toEqual(['sign']);
  expect(job('sign').environment).toBe('desktop-release');
  expect(job('sign').permissions).toBeUndefined(); // the read-only default of the workflow
  expect(desktop).toMatchObject({ permissions: { contents: 'read' } });
});

test('[T0.7-10] the sign job runs no code of the dependencies and reads no cache', () => {
  const steps = job('sign').steps ?? [];
  const uses = steps.flatMap(({ uses }) => (uses ? [uses] : []));
  expect(uses.some((action) => action.startsWith('./'))).toBe(false); // not the setup action: it installs everything
  const installs = steps.filter(({ run }) => /\b(pnpm|npm) (install|ci)\b/.test(run ?? ''));
  expect(installs.map(({ run }) => run?.trim())).toEqual([
    'pnpm install --frozen-lockfile --ignore-scripts --filter @dawwen/desktop',
  ]);
  for (const step of steps.filter(({ uses }) => uses?.startsWith('actions/setup-node'))) {
    expect(step.with?.['package-manager-cache']).toBe(false);
  }
  // Signs with the version, which the app checks (`requireSignedVersion`).
  expect(text(steps)).toContain('tauri signer sign --app-version');
});

test('[T0.7-10] without the key the release still publishes its installers, with no update', () => {
  const sign = job('sign').steps ?? [];
  const [look, ...rest] = sign;
  expect(look?.env).toEqual({
    TAURI_SIGNING_PRIVATE_KEY: '${{ secrets.TAURI_SIGNING_PRIVATE_KEY }}',
  });
  for (const step of rest) expect(step.if).toBe("steps.key.outputs.present == 'true'");
  const release = job('release');
  expect(release.needs).toEqual(['build', 'sign']);
  const download = release.steps?.find(({ with: options }) => options?.['name'] === 'updater');
  expect(download).toMatchObject({ 'continue-on-error': true });
  const beta = release.steps?.find(({ name }) => name === 'Point the beta channel at it');
  expect(beta?.if).toContain('beta.json');
  // The manifest comes after the release, so it never names a missing file.
  const names = release.steps?.map(({ name }) => name) ?? [];
  expect(names.indexOf('Publish')).toBeLessThan(names.indexOf('Point the beta channel at it'));
});

test('[T0.7-10] the channels are release assets, never part of the server image or its deploy', () => {
  const all = text(desktop);
  expect(all).toContain('gh release upload updater-beta');
  expect(all).toContain('gh release upload updater-stable');
  for (const other of ['images.yml', 'ci.yml']) {
    expect(
      readFileSync(resolve(import.meta.dirname, '../../.github/workflows', other), 'utf8'),
    ).not.toMatch(/updater-(beta|stable)|stable\.json|beta\.json/);
  }
});

test('[T0.7-10] promotion to stable is a manual run on main behind desktop-release, with the checks of 06-quality §7', () => {
  expect(desktop.on).toHaveProperty('workflow_dispatch');
  const promote = job('promote');
  expect(promote.if).toBe(
    "github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/main'",
  );
  expect(promote.environment).toBe('desktop-release');
  expect(promote.permissions).toEqual({ contents: 'write', issues: 'read' });
  const script = text(promote.steps);
  expect(script).toContain('updater-manifest.ts promote');
  expect(script).toContain('--label desktop');
  // A run by hand builds nothing and publishes no installer.
  expect(job('build').if).toBe("github.event_name != 'workflow_dispatch'");
  expect(job('release').if).toBe("github.event_name == 'push' && github.ref_type == 'tag'");
});

test('[T0.7-10] the macOS build makes the archive that the updater installs', () => {
  const build = read('desktop-build.yml').jobs['build'];
  const collect = build?.steps?.find(({ name }) => name === 'Collect the installers');
  expect(collect?.run).toContain('.app.tar.gz');
  const checksums = read('desktop-build.yml').jobs['checksums'];
  expect(text(checksums?.steps)).toContain("'*.app.tar.gz'");
});
