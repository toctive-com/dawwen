// SPDX-License-Identifier: AGPL-3.0-only
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, test } from 'vitest';
import { parse } from 'yaml';
import { GENERATED_VARIABLES, SECRET_VARIABLES } from './compose-env.ts';
import {
  fill,
  generatedEnv,
  loadResource,
  mergeCompose,
  PUBLIC_SERVICES,
  pinVolumeSources,
  RESOURCES,
  renderDefinition,
  renderResource,
} from './coolify.ts';

const ROOT = resolve(import.meta.dirname, '../..');
const fakeMerge = (files: readonly string[]) => `# ${files.join(' + ')}\nservices: {}\n`;

describe('fill', () => {
  test('takes the variable of the render before the default', () => {
    expect(fill('https://api.${HOST}:8080', { HOST: 'a.example' }, {})).toBe(
      'https://api.a.example:8080',
    );
    expect(fill('${HOST}', { HOST: 'a.example' }, { HOST: 'b.example' })).toBe('b.example');
    expect(fill('${HOST}', { HOST: 'a.example' }, { HOST: '' })).toBe('a.example');
  });

  test('fails on a name without a value', () => {
    expect(() => fill('${MISSING}', {}, {})).toThrow(/\$\{MISSING\} has no value/);
  });
});

test('the PowerSync settings and streams reach the container unchanged', () => {
  const env = generatedEnv();
  expect(Object.keys(env).sort()).toEqual([...GENERATED_VARIABLES].sort());
  const decode = (value: string | undefined) => Buffer.from(value ?? '', 'base64').toString('utf8');
  expect(decode(env.POWERSYNC_CONFIG_B64)).toBe(
    readFileSync(join(ROOT, 'infra/powersync/service.yaml'), 'utf8'),
  );
  expect(decode(env.POWERSYNC_SYNC_CONFIG_B64)).toBe(
    readFileSync(join(ROOT, 'infra/powersync/sync.yaml'), 'utf8'),
  );
});

test('refuses a resource that is not defined', () => {
  expect(() => loadResource('dawwen-other')).toThrow(/Unknown resource "dawwen-other"/);
});

test('a definition may set only Compose variables that are neither secret nor generated', () => {
  const base = loadResource('dawwen-prod');
  const render = (env: Record<string, string>) =>
    renderDefinition('test', { ...base, env }, {}, fakeMerge);
  expect(() => render({ NOT_IN_COMPOSE: 'x' })).toThrow(/NOT_IN_COMPOSE is not a variable/);
  expect(() => render({ POSTGRES_PASSWORD: 'x' })).toThrow(/POSTGRES_PASSWORD may not be written/);
  expect(() => render({ POWERSYNC_CONFIG_B64: 'x' })).toThrow(/POWERSYNC_CONFIG_B64 may not be/);
});

describe.each(RESOURCES)('%s', (name) => {
  const resource = loadResource(name);

  test('gives a domain only to the public services, with their ports', () => {
    expect(Object.keys(resource.domains).sort()).toEqual([...PUBLIC_SERVICES].sort());
    const { urls } = renderResource(name, {}, fakeMerge);
    const port = (service: string) => new URL(urls.find((u) => u.name === service)?.url ?? '').port;
    expect(['web', 'api', 'powersync'].map(port)).toEqual(['8080', '8080', '8080']);
    expect(port('objectstore')).toBe('3900');
  });

  test('takes the host and the data directory from the environment of the render', () => {
    const rendered = renderResource(
      name,
      { DAWWEN_HOST: 'other.example', DAWWEN_DATA_ROOT: '/srv/dawwen/elsewhere' },
      fakeMerge,
    );
    expect(rendered.urls.map(({ url }) => new URL(url).hostname)).toEqual([
      'other.example',
      'api.other.example',
      'sync.other.example',
      's3.other.example',
    ]);
    expect(rendered.env.DAWWEN_DATA_ROOT).toBe('/srv/dawwen/elsewhere');
  });

  test('sets the variables that are not secret and lists the secrets by name only', () => {
    const rendered = renderResource(name, {}, fakeMerge);
    expect(rendered.compose).toBe(fakeMerge(resource.compose));
    expect(rendered.env).toMatchObject({
      ENVIRONMENT: name === 'dawwen-prod' ? 'production' : 'staging',
      DAWWEN_DATA_ROOT: `/srv/dawwen/${name === 'dawwen-prod' ? 'prod' : 'staging'}`,
      ...generatedEnv(),
    });
    expect(rendered.secrets).toEqual(SECRET_VARIABLES);
    // The public half of the signing key changes only with it (docs/ops/secrets.md).
    expect(rendered.owner).toEqual(['JWT_SIGNING_KID', 'JWT_PUBLIC_KEYS']);
    expect(Object.keys(rendered.env).filter((key) => SECRET_VARIABLES.includes(key))).toEqual([]);
  });
});

test('the hosts by default are those of D-014', () => {
  const hosts = (name: string) =>
    renderResource(name, {}, fakeMerge).urls.map(({ url }) => new URL(url).hostname);
  expect(hosts('dawwen-prod')).toEqual([
    'dawwen.toctive.com',
    'api.dawwen.toctive.com',
    'sync.dawwen.toctive.com',
    's3.dawwen.toctive.com',
  ]);
  expect(hosts('dawwen-staging')).toEqual([
    'staging.dawwen.medisync-solutions.com',
    'api.staging.dawwen.medisync-solutions.com',
    'sync.staging.dawwen.medisync-solutions.com',
    's3.staging.dawwen.medisync-solutions.com',
  ]);
});

describe('mergeCompose', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dawwen-merge-'));
  const write = (files: Record<string, string>) => {
    for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  };
  const base =
    'services:\n  a:\n    # Kept.\n    image: x\n    volumes:\n      - type: bind\n        source: ${ROOT:?}/a\n        target: /a\n    mem_limit: 512m\n';

  test('replaces single values and keeps references, bind sources and comments', () => {
    write({
      'base.yml': base,
      'over.yml': 'services:\n  a:\n    mem_limit: 128m\n    cpus: 0.5\n',
    });
    const merged = mergeCompose(['base.yml', 'over.yml'], dir);
    expect(parse(merged)).toEqual({
      services: {
        a: {
          image: 'x',
          volumes: [{ type: 'bind', source: '${ROOT:?}/a', target: '/a' }],
          mem_limit: '128m',
          cpus: 0.5,
        },
      },
    });
    expect(merged).toContain('# Kept.');
  });

  test('refuses what it could merge differently from Docker', () => {
    write({
      'base.yml': base,
      'new.yml': 'services:\n  b:\n    image: y\n',
      'list.yml': 'services:\n  a:\n    ports: ["1:1"]\n',
      'none.yml': 'volumes: {}\n',
      'bad.yml': 'services: [\n',
    });
    expect(() => mergeCompose(['base.yml', 'new.yml'], dir)).toThrow(/b is not in base.yml/);
    expect(() => mergeCompose(['base.yml', 'list.yml'], dir)).toThrow(/a.ports may only be/);
    expect(() => mergeCompose(['base.yml', 'none.yml'], dir)).toThrow(/no services/);
    expect(() => mergeCompose(['bad.yml'], dir)).toThrow(/bad.yml/);
    expect(() => mergeCompose([], dir)).toThrow(/No Compose file/);
    rmSync(dir, { recursive: true, force: true });
  });
});

test('the staging resource is the production file with the staging limits', () => {
  const services = (name: string) =>
    (parse(renderResource(name).compose) as { services: Record<string, Record<string, unknown>> })
      .services;
  const [prod, staging] = [services('dawwen-prod'), services('dawwen-staging')];
  expect(Object.keys(staging)).toEqual(Object.keys(prod));
  expect(staging.postgres).toMatchObject({ mem_limit: '512m', oom_score_adj: 800, cpus: 0.3 });
  expect(staging.postgres?.image).toBe(prod.postgres?.image);
  // The host is shared: a staging container may not swap past its limit (T0.6-09).
  for (const [name, service] of Object.entries(staging)) {
    expect({ name, swap: service.memswap_limit }).toEqual({ name, swap: service.mem_limit });
  }
});

// Coolify v4.7.13 (SPECIFIC_SERVICES in bootstrap/helpers/constants.php) takes the domains of a service whose image,
// up to the first `:`, is exactly one of these from its own variables and ignores the Domains setting.
const COOLIFY_TEMPLATE_IMAGES = [
  'quay.io/minio/minio',
  'minio/minio',
  'ghcr.io/coollabsio/minio',
  'coollabsio/minio',
  'pgsty/silo',
  'docker.io/pgsty/silo',
  'svhd/logto',
  'dxflrs/garage',
];

test('no image is one that Coolify routes as its own template', () => {
  for (const name of RESOURCES) {
    const { services } = parse(renderResource(name).compose) as {
      services: Record<string, { image?: string }>;
    };
    const templated = Object.entries(services).filter(([, service]) =>
      COOLIFY_TEMPLATE_IMAGES.includes(service.image?.split(':')[0] ?? ''),
    );
    expect({ name, templated }).toEqual({ name, templated: [] });
  }
});

describe('pinVolumeSources', () => {
  const compose = [
    'services:',
    '  a:',
    '    # Kept.',
    '    volumes:',
    '      - type: bind',
    '        source: ${ROOT:?the data}/a',
    '        target: /a',
    '      - ${ROOT}/b:/b:ro',
    '      - named:/c',
    '  b:',
    '    image: x',
    '',
  ].join('\n');

  test('writes the value into long and short sources, and nothing else', () => {
    const pinned = pinVolumeSources(compose, { ROOT: '/srv/x' });
    expect(parse(pinned)).toEqual({
      services: {
        a: {
          volumes: [
            { type: 'bind', source: '/srv/x/a', target: '/a' },
            '/srv/x/b:/b:ro',
            'named:/c',
          ],
        },
        b: { image: 'x' },
      },
    });
    expect(pinned).toContain('# Kept.');
  });

  test('fails on a variable the render does not set', () => {
    expect(() => pinVolumeSources(compose, {})).toThrow(/\$\{ROOT:\?the data\} in a volume source/);
  });

  test('leaves a file without variables in its sources as it is', () => {
    const plain = 'services:\n  a:   { image: x }\n';
    expect(pinVolumeSources(plain, {})).toBe(plain);
  });

  test('the rendered resources have no variable left in any volume source', () => {
    for (const name of RESOURCES) {
      const { services } = parse(renderResource(name).compose) as {
        services: Record<string, { volumes?: (string | { source?: string })[] }>;
      };
      const sources = Object.values(services).flatMap((service) =>
        (service.volumes ?? []).map((volume) =>
          typeof volume === 'string' ? volume : volume.source,
        ),
      );
      expect(sources.filter((source) => source?.includes('${'))).toEqual([]);
      expect(sources).toContain(
        `/srv/dawwen/${name === 'dawwen-prod' ? 'prod' : 'staging'}/postgres`,
      );
    }
  });
});
