// SPDX-License-Identifier: AGPL-3.0-only
// Builds the server images, starts them, and looks for known security problems. Needs Docker.
// pnpm images [api worker sandbox web postgres] [--save <directory>]
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import {
  decodersIn,
  findingsOf,
  missingIn,
  sbomSchema,
  scanSchema,
  waiversSchema,
} from './image-findings.js';
import { postgresImageTag } from './postgres-image.js';

const SYFT =
  'anchore/syft:v1.57.2@sha256:e97e20b6e6d1699c60296b66ab337941724f9bd06ac279d893eda89601fc4b2a';
const GRYPE =
  'anchore/grype:v0.122.1@sha256:661583704a253c0448ed63998b5ea2cd9d5a76ee71eedc4aed439b8ce3e93a1c';
/** As in production (02-architecture §8.1.2). */
const LOCKED = [
  '--read-only',
  '--tmpfs=/tmp',
  '--cap-drop=ALL',
  '--security-opt=no-new-privileges',
];

const root = resolve(import.meta.dirname, '../..');

const docker = (...args: string[]) =>
  execFileSync('docker', args, { encoding: 'utf8', maxBuffer: 2 ** 30 });

/** The output of a container that ends by itself, whether it succeeds or not. */
function outputOf(image: string, ...args: string[]): string {
  try {
    return docker('run', '--rm', '--network=none', ...LOCKED, image, ...args);
  } catch (error) {
    const { stdout = '', stderr = '' } = error as { stdout?: string; stderr?: string };
    return stdout + stderr;
  }
}

function expectThat(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

/** Starts a server and calls it on a free port of this computer. */
async function withServer(
  image: string,
  check: (get: (path: string) => Promise<Response>) => Promise<void>,
  env: Record<string, string> = {},
): Promise<void> {
  const settings = Object.entries(env).map(([name, value]) => `--env=${name}=${value}`);
  const id = docker(
    'run',
    '--detach',
    ...LOCKED,
    ...settings,
    '--publish=127.0.0.1::8080',
    image,
  ).trim();
  try {
    const address = docker('port', id, '8080').trim().split('\n')[0] ?? '';
    const get = async (path: string): Promise<Response> => {
      for (let attempt = 0; ; attempt += 1) {
        try {
          return await fetch(`http://${address}${path}`, { signal: AbortSignal.timeout(5000) });
        } catch (error) {
          if (attempt === 60) throw error;
          await setTimeout(500);
        }
      }
    };
    await check(get);
  } catch (error) {
    console.error(execFileSync('docker', ['logs', id], { encoding: 'utf8' }));
    throw error;
  } finally {
    docker('rm', '--force', id);
  }
}

/** Waits until Postgres in the container answers; its own image has no published port. */
async function untilReady(id: string): Promise<void> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      docker('exec', id, 'pg_isready', '--host=127.0.0.1', '--username=postgres', '--quiet');
      return;
    } catch (error) {
      if (attempt === 60) throw error;
      await setTimeout(500);
    }
  }
}

const CHECKS: Record<string, (image: string) => Promise<void> | void> = {
  api: (image) =>
    withServer(
      image,
      async (get) => {
        expectThat((await get('/healthz')).ok, 'api: /healthz does not answer');
      },
      // The pools connect on first use, and /healthz never uses them: no database is needed here.
      {
        DATABASE_URL: 'postgres://none@127.0.0.1:1/none',
        AUTH_DATABASE_URL: 'postgres://none@127.0.0.1:1/none',
      },
    ),
  worker: (image) => {
    // It has no database here: it must say which setting is missing.
    expectThat(outputOf(image).includes('DATABASE_URL'), 'worker: does not start');
  },
  sandbox: (image) => {
    expectThat(outputOf(image, 'ffmpeg', '-version').startsWith('ffmpeg'), 'sandbox: no ffmpeg');
  },
  postgres: async (image) => {
    const writable = ['/var/run/postgresql', '/var/spool/pgbackrest', '/var/lib/postgresql/data'];
    const id = docker(
      ...['run', '--detach', '--network=none', ...LOCKED],
      ...writable.map((path) => `--tmpfs=${path}:uid=999,gid=999`),
      ...['--env=POSTGRES_PASSWORD=image-check', image],
    ).trim();
    try {
      await untilReady(id);
      const query = ['exec', id, 'psql', '--username=postgres', '--no-psqlrc', '--tuples-only'];
      const level = docker(...query, '--command=SHOW wal_level').trim();
      expectThat(level === 'logical', `postgres: wal_level is ${level}`);
      expectThat(
        docker('exec', id, 'pgbackrest', 'version').startsWith('pgBackRest'),
        'postgres: no pgBackRest',
      );
    } catch (error) {
      console.error(execFileSync('docker', ['logs', id], { encoding: 'utf8' }));
      throw error;
    } finally {
      docker('rm', '--force', id);
    }
  },
  web: (image) =>
    withServer(image, async (get) => {
      const page = await (await get('/any/route')).text();
      expectThat(page.includes('<div id="root">'), 'web: a route of the app is not the app');
      expectThat((await get('/fonts/fonts.css')).ok, 'web: the fonts are missing');
      for (const path of ['/_expo/none.js', '/robots.txt', '/.well-known/none']) {
        expectThat((await get(path)).status === 404, `web: ${path} is missing and not 404`);
      }
    }),
};

function scan(name: string, image: string, directory: string): boolean {
  docker('save', '--output', join(directory, `${name}.tar`), image);
  const mount = `--volume=${directory}:/scan:ro`;
  const source = `docker-archive:/scan/${name}.tar`;
  const syft = docker('run', '--rm', mount, SYFT, source, '--output=syft-json');
  writeFileSync(join(directory, `${name}.syft.json`), syft);
  const convert = ['convert', `/scan/${name}.syft.json`, '--output=spdx-json'];
  writeFileSync(
    join(directory, `${name}.spdx.json`),
    docker('run', '--rm', mount, SYFT, ...convert),
  );
  const grype = docker(
    ...['run', '--rm', mount, '--volume=dawwen-grype:/db', '--env=GRYPE_DB_CACHE_DIR=/db'],
    ...[GRYPE, `sbom:/scan/${name}.syft.json`, '--output=json'],
  );

  const sbom = sbomSchema.parse(JSON.parse(syft));
  const missing = missingIn(name, sbom);
  expectThat(missing.length === 0, `${name}: the list of packages has no ${missing.join(', ')}`);
  const decoders = decodersIn(sbom);
  expectThat(
    decoders.length > 0 === (name === 'sandbox'),
    `${name}: ${decoders.length > 0 ? `has ${decoders.join(', ')}` : 'the list of packages has no ffmpeg'}`,
  );
  const waivers = waiversSchema.parse(
    JSON.parse(readFileSync(join(root, 'security/waivers.json'), 'utf8')),
  );
  const today = new Date().toISOString().slice(0, 10);
  const found = findingsOf(scanSchema.parse(JSON.parse(grype)), waivers, today);
  console.log(
    `${name}: ${found.blocking.length} serious problems with a fix, ${found.waived.length} waived, ${found.withoutFix} without a fix`,
  );
  for (const line of found.blocking) console.error(`  ${line}`);
  return found.blocking.length === 0;
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { save: { type: 'string' } },
});
const names = positionals.length > 0 ? positionals : Object.keys(CHECKS);
const directory = values.save
  ? resolve(values.save)
  : mkdtempSync(join(tmpdir(), 'dawwen-images-'));
mkdirSync(directory, { recursive: true });
try {
  for (const name of names) {
    const check = CHECKS[name];
    if (!check) throw new Error(`There is no image "${name}"`);
    const image = `dawwen-${name}:local`;
    const source =
      name === 'postgres'
        ? ['--file=infra/postgres/image/Dockerfile', 'infra/postgres/image']
        : ['--file=infra/docker/Dockerfile', `--target=${name}`, '.'];
    execFileSync('docker', ['build', `--tag=${image}`, ...source], { cwd: root, stdio: 'inherit' });
    await check(image);
    if (!scan(name, image, directory)) process.exitCode = 1;
    // Published next to the commit tag, and only once (tools/scripts/postgres-image.ts).
    if (name === 'postgres') writeFileSync(join(directory, 'postgres.tag'), postgresImageTag());
  }
} finally {
  if (!values.save) rmSync(directory, { recursive: true });
}
