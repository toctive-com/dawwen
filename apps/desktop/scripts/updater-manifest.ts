// SPDX-License-Identifier: AGPL-3.0-only
// The manifests of the updater channels (F0.7, T0.7-10; 06-quality §6.3 and §7), run by desktop.yml:
//
//   node scripts/updater-manifest.ts write <directory> <version> <repository>  → beta.json on stdout
//   node scripts/updater-manifest.ts promote <beta.json> <issues.json> [stable.json]  → stable.json on stdout
//
// `write` reads the installers and their `.sig` files (`tauri signer sign --app-version`) from one directory. The
// manifest itself is not signed: each signature binds its file to its version, and the app refuses anything else.
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface UpdaterPlatform {
  url: string;
  signature: string;
}

/** The static format of the Tauri updater. */
export interface UpdaterManifest {
  version: string;
  pub_date: string;
  platforms: Record<string, UpdaterPlatform>;
}

/**
 * Which file each system installs. The updater looks for `<os>-<arch>-<installer>` first, then `<os>-<arch>`. The macOS
 * archive holds the universal app, so both kinds of Mac take it. A `.deb` or `.rpm` would also fall back to the
 * AppImage key: updater.rs does not install there and opens the release page instead.
 */
export const UPDATER_FILES = [
  { pattern: /\.app\.tar\.gz$/, platforms: ['darwin-aarch64', 'darwin-x86_64'] },
  { pattern: /\.AppImage$/, platforms: ['linux-x86_64'] },
  { pattern: /-setup\.exe$/, platforms: ['windows-x86_64', 'windows-x86_64-nsis'] },
  { pattern: /\.msi$/, platforms: ['windows-x86_64-msi'] },
] as const;

/** The labels that stop a promotion to `stable` (06-quality §7). */
export const BLOCKING_LABELS = ['P0', 'P1'];
export const BETA_DAYS = 7;

const VERSION = /^(\d+)\.(\d+)\.(\d+)$/;

/** Only plain releases: a `-beta.1` would sort wrong against the plain one after it, and the channel says beta already. */
export function parseVersion(version: string): [number, number, number] {
  const match = VERSION.exec(version);
  if (!match) throw new Error(`"${version}" is not a version like 1.2.3`);
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

export function isNewer(version: string, than: string): boolean {
  const [a, b] = [parseVersion(version), parseVersion(than)];
  const index = a.findIndex((part, i) => part !== b[i]);
  return index !== -1 && (a[index] ?? 0) > (b[index] ?? 0);
}

export interface SignedFile {
  name: string;
  signature: string;
}

/** Every system needs exactly one file, or the manifest would send one of them nowhere. */
export function buildManifest(input: {
  version: string;
  repository: string;
  pubDate: Date;
  files: SignedFile[];
}): UpdaterManifest {
  parseVersion(input.version);
  if (!/^[\w.-]+\/[\w.-]+$/.test(input.repository)) {
    throw new Error(`"${input.repository}" is not owner/name`);
  }
  const base = `https://github.com/${input.repository}/releases/download/desktop-v${input.version}`;
  const platforms: Record<string, UpdaterPlatform> = {};
  for (const { pattern, platforms: keys } of UPDATER_FILES) {
    const found = input.files.filter(({ name }) => pattern.test(name));
    if (found.length !== 1) {
      throw new Error(`Expected one signed file for ${pattern}, found ${found.length}`);
    }
    const [{ name, signature }] = found as [SignedFile];
    if (signature.trim() === '') throw new Error(`The signature of ${name} is empty`);
    for (const key of keys) {
      platforms[key] = { url: `${base}/${encodeURIComponent(name)}`, signature: signature.trim() };
    }
  }
  return { version: input.version, pub_date: input.pubDate.toISOString(), platforms };
}

/** The files with a `.sig` next to them. */
export function signedFilesIn(directory: string): SignedFile[] {
  const names = readdirSync(directory);
  return names
    .filter((name) => names.includes(`${name}.sig`))
    .map((name) => ({ name, signature: readFileSync(join(directory, `${name}.sig`), 'utf8') }));
}

export interface Issue {
  number: number;
  labels: { name: string }[];
}

/** Why `beta` may not become `stable` yet; empty when it may. */
export function promotionErrors(input: {
  beta: UpdaterManifest;
  stable: UpdaterManifest | undefined;
  openDesktopIssues: Issue[];
  now: Date;
}): string[] {
  const errors: string[] = [];
  const published = Date.parse(input.beta.pub_date);
  const days = (input.now.getTime() - published) / 86_400_000;
  if (Number.isNaN(published) || days < BETA_DAYS) {
    errors.push(
      `beta ${input.beta.version} is ${Number.isNaN(days) ? 'of an unknown age' : `${days.toFixed(1)} days old`}; it needs ${BETA_DAYS}`,
    );
  }
  const blocking = input.openDesktopIssues.filter(({ labels }) =>
    labels.some(({ name }) => BLOCKING_LABELS.includes(name)),
  );
  if (blocking.length > 0) {
    errors.push(
      `open P0/P1 desktop issues: ${blocking.map(({ number }) => `#${number}`).join(', ')}`,
    );
  }
  if (input.stable && !isNewer(input.beta.version, input.stable.version)) {
    errors.push(`stable is ${input.stable.version} already, beta is ${input.beta.version}`);
  }
  return errors;
}

const readJson = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8')) as T;

function main([command, ...rest]: string[]): void {
  if (command === 'write') {
    const [directory = '', version = '', repository = ''] = rest;
    const manifest = buildManifest({
      version,
      repository,
      pubDate: new Date(),
      files: signedFilesIn(directory),
    });
    process.stdout.write(`${JSON.stringify(manifest, null, 2)}\n`);
    return;
  }
  if (command === 'promote') {
    const [betaPath = '', issuesPath = '', stablePath] = rest;
    const beta = readJson<UpdaterManifest>(betaPath);
    const errors = promotionErrors({
      beta,
      stable: stablePath ? readJson<UpdaterManifest>(stablePath) : undefined,
      openDesktopIssues: readJson<Issue[]>(issuesPath),
      now: new Date(),
    });
    if (errors.length > 0) throw new Error(`Not promoted: ${errors.join('; ')}`);
    process.stdout.write(`${JSON.stringify(beta, null, 2)}\n`);
    return;
  }
  throw new Error(
    'Use: updater-manifest.ts write <directory> <version> <repository> | promote <beta.json> <issues.json> [stable.json]',
  );
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2));
}
