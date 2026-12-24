// SPDX-License-Identifier: AGPL-3.0-only
// Builds the server images, starts them, and looks for known security problems. Needs Docker.
// pnpm images [api worker sandbox web postgres] [--save <directory>]
import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import {
  decoderFilesIn,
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
  sandbox: checkSandbox,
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

/** Every path in the image, from its file system rather than its package lists. */
function filesOf(image: string): string[] {
  const id = docker('create', image).trim();
  try {
    const archive = execFileSync('docker', ['export', id], { maxBuffer: 2 ** 31 });
    return execFileSync('tar', ['--list'], { input: archive, encoding: 'utf8', maxBuffer: 2 ** 30 })
      .split('\n')
      .filter(Boolean);
  } finally {
    docker('rm', id);
  }
}

/** A WAV of one second of silence, 8-bit mono at 8 kHz. */
function silence(): Buffer {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'latin1');
  header.writeUInt32LE(36 + 8000, 4);
  header.write('WAVEfmt ', 8, 'latin1');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(8000, 24);
  header.writeUInt32LE(8000, 28);
  header.writeUInt16LE(1, 32);
  header.writeUInt16LE(8, 34);
  header.write('data', 36, 'latin1');
  header.writeUInt32LE(8000, 40);
  return Buffer.concat([header, Buffer.alloc(8000, 0x80)]);
}

/**
 * The sandbox as Compose runs it (02-architecture §8.1.2): no network, read-only, the user of the spool. Its ffmpeg has
 * the file protocol only, Node cannot reach anything, a recording goes through the spool, and a playlist that names a
 * URL is refused (F0.7 AC 19; the same files without Docker in apps/sandbox/src/sandbox.integration.test.ts).
 */
async function checkSandbox(image: string): Promise<void> {
  const run = (...args: string[]) =>
    docker('run', '--rm', '--network=none', ...LOCKED, '--user=65532:65532', ...args);
  const protocols = run('--entrypoint=/usr/local/bin/ffmpeg', image, '-hide_banner', '-protocols');
  expectThat(
    protocols.replace(/\s+/g, ' ').trim() === 'Supported file protocols: Input: file Output: file',
    `sandbox: ffmpeg has other protocols than file: ${protocols}`,
  );
  const outbound = run(
    '--entrypoint=/nodejs/bin/node',
    image,
    '-e',
    "fetch('https://example.com', { signal: AbortSignal.timeout(3000) }).then(() => console.log('reached'), () => console.log('blocked'))",
  );
  expectThat(outbound.trim() === 'blocked', 'sandbox: reaches the network');

  const spool = mkdtempSync(join(tmpdir(), 'dawwen-spool-'));
  const jobs = {
    voice: { input: silence(), expect: '"status":"ok"' },
    playlist: {
      input: Buffer.from('#EXTM3U\n#EXTINF:10,\nhttp://127.0.0.1:9/x\n#EXT-X-ENDLIST\n'),
      expect: '"reason":"format_not_allowed"',
    },
  };
  const request = JSON.stringify({
    op: 'audio.normalize',
    limits: { input_bytes: 1_000_000, output_bytes: 1_000_000, duration_s: 600, wall_s: 60 },
  });
  for (const [job, { input }] of Object.entries(jobs)) {
    mkdirSync(join(spool, 'in', job), { recursive: true });
    writeFileSync(join(spool, 'in', job, 'input'), input);
    writeFileSync(join(spool, 'in', job, 'request.json'), request);
  }
  mkdirSync(join(spool, 'out'));
  // The container's user is not the one of this computer.
  for (const path of [
    spool,
    join(spool, 'in'),
    join(spool, 'out'),
    ...Object.keys(jobs).map((job) => join(spool, 'in', job)),
  ]) {
    chmodSync(path, 0o777);
  }
  const id = docker(
    ...['run', '--detach', '--network=none', ...LOCKED, '--user=65532:65532', '--pids-limit=128'],
    ...['--tmpfs=/work:uid=65532,gid=65532', `--volume=${spool}:/spool`, image],
  ).trim();
  try {
    // out/ belongs to the container's user now; it reads the results itself.
    const resultOf = (job: string) =>
      docker(
        ...['exec', id, '/nodejs/bin/node', '-e'],
        `const fs = require('fs'); const path = '/spool/out/${job}/result.json'; process.stdout.write(fs.existsSync(path) ? fs.readFileSync(path, 'utf8') : '')`,
      );
    for (const [job, { expect }] of Object.entries(jobs)) {
      let text = '';
      for (let attempt = 0; text === ''; attempt += 1) {
        if (attempt === 120) throw new Error(`sandbox: no result for ${job}`);
        await setTimeout(500);
        text = resultOf(job);
      }
      expectThat(text.includes(expect), `sandbox: ${job} gave ${text}`);
      expectThat(
        !existsSync(join(spool, 'in', job)),
        `sandbox: the input of ${job} is still there`,
      );
    }
  } catch (error) {
    console.error(execFileSync('docker', ['logs', id], { encoding: 'utf8' }));
    throw error;
  } finally {
    docker('rm', '--force', id);
    // Written by the container's user; Docker can remove what this user cannot.
    docker(
      'run',
      '--rm',
      `--volume=${spool}:/spool`,
      '--entrypoint=/nodejs/bin/node',
      image,
      '-e',
      "require('fs').rmSync('/spool/out', { recursive: true, force: true })",
    );
    rmSync(spool, { recursive: true, force: true });
  }
}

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
    `${name}: ${decoders.length > 0 ? `has ${decoders.join(', ')}` : 'the list of packages has no decoder'}`,
  );
  // By the files as well: a program without a package is invisible to the list above.
  const files = decoderFilesIn(filesOf(image));
  expectThat(
    files.length > 0 === (name === 'sandbox'),
    `${name}: ${files.length > 0 ? `has ${files.slice(0, 5).join(', ')}` : 'has no ffmpeg file'}`,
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
