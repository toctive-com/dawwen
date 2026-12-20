// SPDX-License-Identifier: AGPL-3.0-only
// Compares the time-zone data of the server images with the latest release (docs/images.md). Needs Docker and the network.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { concernsEgypt, newerReleases } from './tz-news.js';

const root = resolve(import.meta.dirname, '../..');
const dockerfile = readFileSync(join(root, 'infra/docker/Dockerfile'), 'utf8');
const [, base] = /^FROM (\S+) AS node$/m.exec(dockerfile) ?? [];
if (base === undefined) throw new Error('infra/docker/Dockerfile has no stage "node"');
const bundled = execFileSync(
  'docker',
  ['run', '--rm', '--network=none', base, '--print', 'process.versions.tz'],
  { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] },
).trim();

const response = await fetch('https://data.iana.org/time-zones/tzdb/NEWS', {
  signal: AbortSignal.timeout(30_000),
});
if (!response.ok) throw new Error(`data.iana.org answered ${String(response.status)}`);
const newer = newerReleases(await response.text(), bundled);

if (newer.length === 0) console.log(`The images have the latest time-zone data, ${bundled}.`);
for (const release of newer) {
  const level = concernsEgypt(release) ? 'error' : 'warning';
  if (level === 'error') process.exitCode = 1;
  const future = release.future.replaceAll(/\s+/g, ' ') || 'Nothing changes for the future.';
  // GitHub shows these lines at the top of the run.
  console.log(`::${level}::Time-zone data ${bundled} is older than ${release.version}. ${future}`);
}
