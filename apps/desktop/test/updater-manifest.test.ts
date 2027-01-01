// SPDX-License-Identifier: AGPL-3.0-only
// The manifests of the updater channels that desktop.yml writes and promotes (T0.7-10, 06-quality §6.3 and §7).
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import {
  buildManifest,
  type Issue,
  isNewer,
  promotionErrors,
  signedFilesIn,
  type UpdaterManifest,
} from '../scripts/updater-manifest.ts';

const FILES = [
  { name: 'Dawwen_1.2.0_universal.app.tar.gz', signature: 'c2lnLW1hYw==' },
  { name: 'Dawwen_1.2.0_amd64.AppImage', signature: 'c2lnLWxpbnV4' },
  { name: 'Dawwen_1.2.0_x64-setup.exe', signature: 'c2lnLW5zaXM=' },
  { name: 'Dawwen_1.2.0_x64_en-US.msi', signature: 'c2lnLW1zaQ==\n' },
];
const PUBLISHED = new Date('2027-01-01T10:00:00Z');
const manifest = (files = FILES, version = '1.2.0') =>
  buildManifest({ version, repository: 'toctive-com/dawwen', pubDate: PUBLISHED, files });

test('[T0.7-10] each system gets the file of its installer and its signature', () => {
  const { version, pub_date, platforms } = manifest();
  expect(version).toBe('1.2.0');
  expect(pub_date).toBe('2027-01-01T10:00:00.000Z');
  const base = 'https://github.com/toctive-com/dawwen/releases/download/desktop-v1.2.0';
  expect(platforms).toEqual({
    'darwin-aarch64': {
      url: `${base}/Dawwen_1.2.0_universal.app.tar.gz`,
      signature: 'c2lnLW1hYw==',
    },
    'darwin-x86_64': {
      url: `${base}/Dawwen_1.2.0_universal.app.tar.gz`,
      signature: 'c2lnLW1hYw==',
    },
    'linux-x86_64': { url: `${base}/Dawwen_1.2.0_amd64.AppImage`, signature: 'c2lnLWxpbnV4' },
    'windows-x86_64': { url: `${base}/Dawwen_1.2.0_x64-setup.exe`, signature: 'c2lnLW5zaXM=' },
    'windows-x86_64-nsis': { url: `${base}/Dawwen_1.2.0_x64-setup.exe`, signature: 'c2lnLW5zaXM=' },
    'windows-x86_64-msi': { url: `${base}/Dawwen_1.2.0_x64_en-US.msi`, signature: 'c2lnLW1zaQ==' },
  });
  // A .deb or .rpm is never offered in place (updater.rs opens the release page there).
  expect(Object.keys(platforms).some((key) => /deb|rpm/.test(key))).toBe(false);
});

test.each([
  ['a missing system', FILES.slice(1), /app\\.tar\\.gz.*found 0/],
  ['two files of one kind', [...FILES, { name: 'Other.AppImage', signature: 'x' }], /found 2/],
  ['an empty signature', [...FILES.slice(0, 3), { name: 'a.msi', signature: ' ' }], /is empty/],
])('[T0.7-10] %s stops the release', (_case, files, error) => {
  expect(() => manifest(files)).toThrow(error);
});

test.each(['1.2', 'v1.2.0', '1.2.0-beta.1', '1.2.0; rm'])(
  '[T0.7-10] the version %s stops the release',
  (version) => {
    expect(() => manifest(FILES, version)).toThrow('is not a version');
  },
);

test('[T0.7-10] only files with a signature next to them are read', () => {
  const directory = mkdtempSync(join(tmpdir(), 'dawwen-manifest-'));
  try {
    for (const name of ['a.AppImage', 'a.AppImage.sig', 'a.deb', 'SHA256SUMS']) {
      writeFileSync(join(directory, name), name === 'a.AppImage.sig' ? 'c2ln\n' : 'x');
    }
    expect(signedFilesIn(directory)).toEqual([{ name: 'a.AppImage', signature: 'c2ln\n' }]);
  } finally {
    rmSync(directory, { recursive: true });
  }
});

test.each([
  ['1.2.1', '1.2.0', true],
  ['1.10.0', '1.9.9', true],
  ['2.0.0', '1.99.99', true],
  ['1.2.0', '1.2.0', false],
  ['1.1.9', '1.2.0', false],
])('[T0.7-10] %s is newer than %s: %s', (a, b, newer) => {
  expect(isNewer(a, b)).toBe(newer);
});

const day = 86_400_000;
const issue = (number: number, ...labels: string[]): Issue => ({
  number,
  labels: labels.map((name) => ({ name })),
});
const promote = (options: { days: number; issues?: Issue[]; stable?: UpdaterManifest }) =>
  promotionErrors({
    beta: manifest(),
    stable: options.stable,
    openDesktopIssues: options.issues ?? [],
    now: new Date(PUBLISHED.getTime() + options.days * day),
  });

test('[T0.7-10] beta becomes stable after 7 days without an open P0/P1 desktop issue', () => {
  expect(promote({ days: 7 })).toEqual([]);
  expect(
    promote({ days: 9, issues: [issue(3, 'desktop', 'P2')], stable: manifest(FILES, '1.1.0') }),
  ).toEqual([]);
});

test('[T0.7-10] a younger beta, a P0/P1 or an older beta is not promoted', () => {
  expect(promote({ days: 6.5 })).toEqual(['beta 1.2.0 is 6.5 days old; it needs 7']);
  expect(
    promote({ days: 8, issues: [issue(12, 'desktop', 'P1'), issue(14, 'P0', 'desktop')] }),
  ).toEqual(['open P0/P1 desktop issues: #12, #14']);
  expect(promote({ days: 8, stable: manifest(FILES, '1.2.0') })).toEqual([
    'stable is 1.2.0 already, beta is 1.2.0',
  ]);
  expect(
    promotionErrors({
      beta: { ...manifest(), pub_date: 'yesterday' },
      stable: undefined,
      openDesktopIssues: [],
      now: PUBLISHED,
    }),
  ).toEqual(['beta 1.2.0 is of an unknown age; it needs 7']);
});
