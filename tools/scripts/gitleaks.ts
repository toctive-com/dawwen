// SPDX-License-Identifier: AGPL-3.0-only
// Scans for secrets with a pinned gitleaks: all commits by default, or the staged changes with --staged.
// The first run downloads the release for this platform and verifies its checksum.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const VERSION = '8.30.1';

/** From gitleaks_8.30.1_checksums.txt. Update together with VERSION. */
const CHECKSUMS: Record<string, string> = {
  'darwin_arm64.tar.gz': 'b40ab0ae55c505963e365f271a8d3846efbc170aa17f2607f13df610a9aeb6a5',
  'darwin_x64.tar.gz': 'dfe101a4db2255fc85120ac7f3d25e4342c3c20cf749f2c20a18081af1952709',
  'linux_arm64.tar.gz': 'e4a487ee7ccd7d3a7f7ec08657610aa3606637dab924210b3aee62570fb4b080',
  'linux_x64.tar.gz': '551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb',
  'windows_arm64.zip': 'b95f5e4f5c425cedca7ee203d9afd29597e692c4924a12ed42f970537c72cc0f',
  'windows_x64.zip': 'd29144deff3a68aa93ced33dddf84b7fdc26070add4aa0f4513094c8332afc4e',
};

const root = resolve(import.meta.dirname, '../..');

export function releaseFor(platform: string, arch: string): { asset: string; sha256: string } {
  const suffix = platform === 'win32' ? `windows_${arch}.zip` : `${platform}_${arch}.tar.gz`;
  const sha256 = CHECKSUMS[suffix];
  if (!sha256) throw new Error(`No pinned gitleaks release for ${platform} ${arch}`);
  return { asset: `gitleaks_${VERSION}_${suffix}`, sha256 };
}

export function verifyChecksum(content: Uint8Array, sha256: string): void {
  const actual = createHash('sha256').update(content).digest('hex');
  if (actual !== sha256) {
    throw new Error(`gitleaks checksum mismatch: expected ${sha256}, got ${actual}`);
  }
}

/** Retries failed attempts, because a short network problem must not block a commit or a merge. */
export async function retry<T>(
  attempt: () => Promise<T>,
  { attempts = 4, delayMs = 2_000 } = {},
): Promise<T> {
  for (let n = 1; ; n += 1) {
    try {
      return await attempt();
    } catch (error) {
      if (n >= attempts) throw error;
      console.error(`Attempt ${n} of ${attempts} failed: ${String(error)}`);
      await setTimeout(delayMs * n);
    }
  }
}

async function download(url: string): Promise<Uint8Array> {
  const response = await fetch(url, { signal: AbortSignal.timeout(120_000) });
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
  return new Uint8Array(await response.arrayBuffer());
}

async function install(): Promise<string> {
  const cache = join(root, 'node_modules/.cache/gitleaks');
  const target = join(cache, VERSION);
  const binary = join(target, process.platform === 'win32' ? 'gitleaks.exe' : 'gitleaks');
  if (existsSync(binary)) return binary;

  const { asset, sha256 } = releaseFor(process.platform, process.arch);
  console.error(`Downloading ${asset}`);
  const archive = await retry(() =>
    download(`https://github.com/gitleaks/gitleaks/releases/download/v${VERSION}/${asset}`),
  );
  verifyChecksum(archive, sha256);

  // Unpack next to the target and rename, so an interrupted run never leaves half an install.
  mkdirSync(cache, { recursive: true });
  const staging = mkdtempSync(join(cache, 'tmp-'));
  try {
    writeFileSync(join(staging, asset), archive);
    // Windows ships bsdtar, which also reads zip files.
    const tar = spawnSync('tar', ['-xf', asset], { cwd: staging, stdio: 'inherit' });
    if (tar.status !== 0) throw new Error(`Could not unpack ${asset}`);
    rmSync(join(staging, asset));
    if (!existsSync(binary)) renameSync(staging, target);
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
  return binary;
}

/** Returns the exit code of gitleaks: 0 when nothing was found. */
export async function scan(repository: string, { staged }: { staged: boolean }): Promise<number> {
  const binary = await install();
  const args = ['git', '--no-banner', '--redact', '--verbose', '--log-level=warn'];
  args.push('--config', join(root, '.gitleaks.toml'));
  if (staged) args.push('--pre-commit', '--staged');
  const result = spawnSync(binary, [...args, repository], { stdio: 'inherit' });
  return result.status ?? 1;
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await scan(root, { staged: process.argv.includes('--staged') });
  if (process.exitCode !== 0) {
    console.error('Possible secret found. Remove it, and rotate it if it was ever real.');
  }
}
