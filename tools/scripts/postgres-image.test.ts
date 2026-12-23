// SPDX-License-Identifier: AGPL-3.0-only
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, expect, test } from 'vitest';
import { parse } from 'yaml';
import { POSTGRES_IMAGE, POSTGRES_IMAGE_DIR, postgresImageTag } from './postgres-image.ts';

const ROOT = resolve(import.meta.dirname, '../..');
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');

/** The canonical table of roles in 02-architecture §9.2: name, LOGIN, BYPASSRLS. */
function plannedRoles(): { name: string; login: boolean; bypassRls: boolean }[] {
  const plan = read('docs/plan/02-architecture.md');
  const table = plan.slice(
    plan.indexOf('**Postgres roles (canonical table'),
    plan.indexOf('`plan-lint` (T0.1-11)'),
  );
  return [...table.matchAll(/^\s*\| `(\w+)` \| ([^|]+) \| ([^|]+) \|/gm)].map(
    ([, name, login, bypass]) => ({
      name: name as string,
      login: /^\W*yes/.test(login as string),
      bypassRls: /^\W*yes/.test(bypass as string),
    }),
  );
}

/** The roles of roles.sql with their attributes. */
const rolesSql = new Map(
  [...read('infra/postgres/image/roles.sql').matchAll(/ensure_role\('(\w+)', '([^']+)'\)/g)].map(
    ([, name, attributes]) => [name as string, (attributes as string).split(' ')],
  ),
);

const scratch = mkdtempSync(join(tmpdir(), 'dawwen-postgres-image-'));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

test('the Compose file runs the image built from the current files of infra/postgres/image', () => {
  const compose = parse(read('infra/compose/docker-compose.yml')) as {
    services: { postgres: { image: string } };
  };
  const expected = `${POSTGRES_IMAGE}:${postgresImageTag()}`;
  expect(compose.services.postgres.image, `set the image of postgres to ${expected}`).toBe(
    expected,
  );
});

test('the tag changes with any file of the image, and only then', () => {
  const copy = join(scratch, 'image');
  cpSync(POSTGRES_IMAGE_DIR, copy, { recursive: true });
  const tag = postgresImageTag(copy);
  expect(tag).toMatch(/^17-[0-9a-f]{16}$/);
  expect(postgresImageTag(copy)).toBe(tag);
  writeFileSync(join(copy, 'small.conf'), `${readFileSync(join(copy, 'small.conf'), 'utf8')}\n`);
  expect(postgresImageTag(copy)).not.toBe(tag);
});

test('roles.sql has exactly the roles of 02-architecture §9.2, with their LOGIN and BYPASSRLS', () => {
  const planned = plannedRoles();
  expect(planned.length).toBeGreaterThanOrEqual(9);
  expect([...rolesSql.keys()].sort()).toEqual(planned.map(({ name }) => name).sort());
  for (const { name, login, bypassRls } of planned) {
    const attributes = rolesSql.get(name) ?? [];
    expect(attributes, name).toContain(login ? 'LOGIN' : 'NOLOGIN');
    expect(attributes, name).toContain(bypassRls ? 'BYPASSRLS' : 'NOBYPASSRLS');
    expect(attributes, name).toContain(name === 'powersync_repl' ? 'REPLICATION' : 'NOREPLICATION');
  }
});

test('every role that signs in gets a password: from a variable in the container, and in development', () => {
  const login = [...rolesSql]
    .filter(([, attributes]) => attributes.includes('LOGIN'))
    .map(([name]) => name);
  const script = read('infra/postgres/image/dawwen-roles');
  const development = read('infra/postgres/dev-init.sql');
  for (const role of login) {
    expect(script, role).toMatch(new RegExp(`\\[${role}\\]=\\w+_PASSWORD`));
    expect(development, role).toContain(`ALTER ROLE ${role} PASSWORD '${role}'`);
  }
});
