// SPDX-License-Identifier: AGPL-3.0-only
// Builds the server images, starts them, and looks for known security problems. Needs Docker.
// pnpm images [api worker sandbox web postgres] [--save <directory>]
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { SANDBOX_UID, SPOOL_GID, SPOOL_MODES, SPOOL_UID } from '@dawwen/core';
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
    checkWorkerSpool(image);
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
    withServer(
      image,
      async (get) => {
        const page = await (await get('/any/route')).text();
        expectThat(page.includes('<div id="root">'), 'web: a route of the app is not the app');
        expectThat((await get('/fonts/fonts.css')).ok, 'web: the fonts are missing');
        for (const path of ['/_expo/none.js', '/robots.txt', '/.well-known/none']) {
          expectThat((await get(path)).status === 404, `web: ${path} is missing and not 404`);
        }
        await checkAssociations(get);
      },
      WELL_KNOWN,
    ),
};

/** Made-up values of the associated-domain files (D-014); the real ones come from the store accounts (docs/infra.md). */
const WELL_KNOWN = {
  WELL_KNOWN_APPLE_APP_IDS: 'ABCDE12345.com.example.app,ABCDE12345.com.example.app.dev',
  WELL_KNOWN_ANDROID_PACKAGE: 'com.example.app',
  WELL_KNOWN_ANDROID_CERT_SHA256: Array.from({ length: 32 }, () => 'AB').join(':'),
};

/**
 * Apple and Google fetch these without following a redirect and want JSON (F0.4 "Associated domains"): each answers
 * 200 itself, as application/json, with the values of the environment.
 */
async function checkAssociations(get: (path: string) => Promise<Response>): Promise<void> {
  const fetchJson = async (path: string): Promise<unknown> => {
    const response = await get(path);
    expectThat(response.status === 200 && !response.redirected, `web: ${path} is not a 200`);
    const type = response.headers.get('content-type') ?? '';
    expectThat(type.startsWith('application/json'), `web: ${path} is served as ${type}`);
    return response.json();
  };
  const apple = (await fetchJson('/.well-known/apple-app-site-association')) as {
    webcredentials?: { apps?: string[] };
    applinks?: { details?: { appIDs?: string[] }[] };
  };
  const apps = WELL_KNOWN.WELL_KNOWN_APPLE_APP_IDS.split(',');
  expectThat(
    JSON.stringify(apple.webcredentials?.apps) === JSON.stringify(apps) &&
      JSON.stringify(apple.applinks?.details?.[0]?.appIDs) === JSON.stringify(apps),
    'web: apple-app-site-association does not name the apps of WELL_KNOWN_APPLE_APP_IDS',
  );
  const [android] = (await fetchJson('/.well-known/assetlinks.json')) as {
    relation?: string[];
    target?: { package_name?: string; sha256_cert_fingerprints?: string[] };
  }[];
  expectThat(
    android?.target?.package_name === WELL_KNOWN.WELL_KNOWN_ANDROID_PACKAGE &&
      android.target.sha256_cert_fingerprints?.[0] === WELL_KNOWN.WELL_KNOWN_ANDROID_CERT_SHA256 &&
      (android.relation ?? []).includes('delegate_permission/common.get_login_creds'),
    'web: assetlinks.json does not name the app of WELL_KNOWN_ANDROID_*',
  );
}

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

const WORKER_USER = `${SPOOL_UID}:${SPOOL_GID}`;
const SANDBOX_USER = `${SANDBOX_UID}:${SPOOL_GID}`;
const mode = (value: number) => value.toString(8).padStart(4, '0');

/** The owner and mode of each path in a container of the image, as `uid:gid mode`. */
function ownersIn(image: string, paths: string[], ...args: string[]): Record<string, string> {
  const script = `const fs = require('fs'); console.log(JSON.stringify(Object.fromEntries(process.argv.slice(1).map((path) => { const s = fs.lstatSync(path); return [path, s.uid + ':' + s.gid + ' ' + (s.mode & 0o7777).toString(8).padStart(4, '0')]; }))))`;
  return JSON.parse(
    docker(
      'run',
      '--rm',
      '--network=none',
      ...LOCKED,
      ...args,
      '--entrypoint=/nodejs/bin/node',
      image,
      '-e',
      script,
      ...paths,
    ),
  ) as Record<string, string>;
}

/** What a lane of the spool must look like (packages/core/src/media/spool.ts), in production and in a new volume. */
function laneLayout(lane: string): Record<string, string> {
  return {
    [lane]: `${WORKER_USER} ${mode(SPOOL_MODES.inDir)}`,
    [`${lane}/in`]: `${WORKER_USER} ${mode(SPOOL_MODES.inDir)}`,
    [`${lane}/out`]: `${SANDBOX_USER} ${mode(SPOOL_MODES.outDir)}`,
  };
}

function expectLayout(
  name: string,
  found: Record<string, string>,
  expected: Record<string, string>,
) {
  expectThat(
    JSON.stringify(found) === JSON.stringify(expected),
    `${name}: the spool is ${JSON.stringify(found)}, not ${JSON.stringify(expected)}`,
  );
}

/** The worker's spools carry the same owners as the sandbox's, so either can be the first to fill a new volume. */
function checkWorkerSpool(image: string): void {
  const expected = {
    '/spool': `${WORKER_USER} ${mode(SPOOL_MODES.inDir)}`,
    ...laneLayout('/spool/short'),
    ...laneLayout('/spool/long'),
  };
  expectLayout('worker', ownersIn(image, Object.keys(expected)), expected);
}

/**
 * The sandbox as Compose runs it (02-architecture §8.1.2): no network, read-only, its own user in the group of the
 * spool, under an init. Its ffmpeg has the file protocol only, Node cannot reach anything, and a recording goes through
 * a new Docker volume of the spool while a playlist that names a URL is refused (F0.7 AC 19; the same files without
 * Docker in apps/sandbox/src/sandbox.integration.test.ts). The worker's part is played by a container of the worker's
 * user: it writes the jobs, reads the results and clears both sides; the sandbox can change nothing in in/.
 */
async function checkSandbox(image: string): Promise<void> {
  const run = (...args: string[]) =>
    docker('run', '--rm', '--network=none', ...LOCKED, `--user=${SANDBOX_USER}`, ...args);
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
  expectLayout(
    'sandbox',
    ownersIn(image, ['/spool', '/spool/in', '/spool/out']),
    laneLayout('/spool'),
  );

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
  // Docker fills a new volume from the image the first container mounts, owners and modes included.
  const volume = `dawwen-images-spool-${process.pid}`;
  docker('volume', 'create', volume);
  const mount = `--volume=${volume}:/spool`;
  /** Node in a container of the worker's user, with the spool mounted. */
  const asWorker = (script: string, ...args: string[]) =>
    docker(
      ...['run', '--rm', '--network=none', ...LOCKED, `--user=${WORKER_USER}`, mount],
      ...['--entrypoint=/nodejs/bin/node', image, '-e', script, ...args],
    );
  let id = '';
  try {
    id = docker(
      ...['run', '--detach', '--init', '--network=none', ...LOCKED, `--user=${SANDBOX_USER}`],
      ...[
        '--pids-limit=128',
        `--tmpfs=/work:uid=${SANDBOX_UID},gid=${SPOOL_GID},mode=0700`,
        mount,
        image,
      ],
    ).trim();
    expectLayout(
      'sandbox (a new volume)',
      ownersIn(image, ['/spool', '/spool/in', '/spool/out'], mount),
      laneLayout('/spool'),
    );
    // As SpoolClient writes a job: a draft with the modes of in/, renamed when it is whole.
    for (const [job, { input }] of Object.entries(jobs)) {
      asWorker(
        `const fs = require('fs'); const [job, input, request] = process.argv.slice(1);
         const draft = '/spool/in/' + job + '.tmp';
         fs.mkdirSync(draft, { mode: ${SPOOL_MODES.inDir} });
         fs.writeFileSync(draft + '/input', Buffer.from(input, 'base64'), { flag: 'wx', mode: ${SPOOL_MODES.inFile} });
         fs.writeFileSync(draft + '/request.json', request, { flag: 'wx', mode: ${SPOOL_MODES.inFile} });
         fs.renameSync(draft, '/spool/in/' + job);`,
        job,
        input.toString('base64'),
        request,
      );
    }
    const resultOf = (job: string) =>
      asWorker(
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
    }
    // The sandbox left in/ alone and its markers are gone; what it wrote has the group of the spool.
    const owners = ownersIn(
      image,
      [
        '/spool/in/voice',
        '/spool/in/voice/input',
        '/spool/out/voice',
        '/spool/out/voice/result.json',
        '/spool/out/voice/normalized.opus',
      ],
      mount,
    );
    expectLayout('sandbox (after the jobs)', owners, {
      '/spool/in/voice': `${WORKER_USER} ${mode(SPOOL_MODES.inDir)}`,
      '/spool/in/voice/input': `${WORKER_USER} ${mode(SPOOL_MODES.inFile)}`,
      '/spool/out/voice': `${SANDBOX_USER} ${mode(SPOOL_MODES.outDir)}`,
      '/spool/out/voice/result.json': `${SANDBOX_USER} ${mode(SPOOL_MODES.outFile)}`,
      // Written by ffmpeg under the umask of the sandbox (0007).
      '/spool/out/voice/normalized.opus': `${SANDBOX_USER} 0660`,
    });
    const markers = asWorker(
      `console.log(require('fs').readdirSync('/spool/out').filter((name) => name.endsWith('.claimed')).length)`,
    );
    expectThat(markers.trim() === '0', 'sandbox: a claimed marker stayed after the result');
    // The sandbox's user can create, rename or delete nothing in in/.
    const attempts = docker(
      'exec',
      id,
      '/nodejs/bin/node',
      '-e',
      `const fs = require('fs'); const tries = {
         create: () => fs.writeFileSync('/spool/in/new', ''),
         mkdir: () => fs.mkdirSync('/spool/in/voice/claimed'),
         write: () => fs.appendFileSync('/spool/in/voice/request.json', 'x'),
         rename: () => fs.renameSync('/spool/in/voice', '/spool/in/moved'),
         delete: () => fs.rmSync('/spool/in/playlist/input'),
       };
       console.log(JSON.stringify(Object.entries(tries).map(([name, attempt]) => { try { attempt(); return name + ': allowed'; } catch (error) { return name + ': ' + error.code; } })));`,
    );
    const outcomes = JSON.parse(attempts) as string[];
    expectThat(
      outcomes.every((line) => /: E(ACCES|PERM)$/.test(line)),
      `sandbox: may change in/: ${outcomes.join(', ')}`,
    );
    // The worker deletes the input and, after the upload, the outputs.
    asWorker(
      `const fs = require('fs'); for (const side of ['in', 'out']) for (const name of fs.readdirSync('/spool/' + side)) fs.rmSync('/spool/' + side + '/' + name, { recursive: true });`,
    );
    const left = asWorker(
      `const fs = require('fs'); console.log(JSON.stringify([...fs.readdirSync('/spool/in'), ...fs.readdirSync('/spool/out')]))`,
    );
    expectThat(left.trim() === '[]', `sandbox: the worker could not clear the spool: ${left}`);
    const logs = execFileSync('docker', ['logs', id], { encoding: 'utf8' });
    expectThat(!logs.includes('will not reap'), `sandbox: does not reap its strays: ${logs}`);
  } catch (error) {
    if (id !== '') console.error(execFileSync('docker', ['logs', id], { encoding: 'utf8' }));
    throw error;
  } finally {
    if (id !== '') docker('rm', '--force', id);
    docker('volume', 'rm', '--force', volume);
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
/**
 * Builds an image, trying again when a download breaks off. Upstream sources such as ffmpeg.org sometimes reset the
 * connection; Docker keeps the finished layers, so another try only repeats the failed step. The checksums in the
 * Dockerfile still guard what is downloaded.
 */
async function buildWithRetries(args: string[], tries = 3): Promise<void> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      execFileSync('docker', args, { cwd: root, stdio: 'inherit' });
      return;
    } catch (error) {
      if (attempt >= tries) throw error;
      console.error(`docker build failed (try ${attempt} of ${tries}); trying again in 30 s`);
      await setTimeout(30_000);
    }
  }
}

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
    await buildWithRetries(['build', `--tag=${image}`, ...source]);
    await check(image);
    if (!scan(name, image, directory)) process.exitCode = 1;
    // Published next to the commit tag, and only once (tools/scripts/postgres-image.ts).
    if (name === 'postgres') writeFileSync(join(directory, 'postgres.tag'), postgresImageTag());
  }
} finally {
  if (!values.save) rmSync(directory, { recursive: true });
}
