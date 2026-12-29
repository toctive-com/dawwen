// SPDX-License-Identifier: AGPL-3.0-only
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';
import { parse } from 'yaml';
import { enqueueJob, jobState, restartCounts } from './probes.ts';
import {
  assertEphemeral,
  BACKEND_NETWORK,
  CHAOS_PROJECT,
  chaosCompose,
  type CommandResult,
  type Docker,
  literal,
  Stack,
} from './stack.ts';

/** A Docker that records its calls and answers from a list of rules. */
function fakeDocker(
  answer: (kind: string, args: readonly string[]) => Partial<CommandResult> = () => ({}),
) {
  const calls: string[] = [];
  const docker: Docker = (kind, args) => {
    calls.push(`${kind} ${args.join(' ')}`);
    return { status: 0, stdout: '', stderr: '', ...answer(kind, args) };
  };
  return { calls, docker };
}

describe('the chaos stack (06-quality §2.7: the ephemeral CI stack only)', () => {
  test('runs on the Docker of this computer', () => {
    expect(() => assertEphemeral({}, 'unix:///var/run/docker.sock')).not.toThrow();
    expect(() =>
      assertEphemeral({ DOCKER_HOST: 'unix:///run/user/1000/docker.sock' }, ''),
    ).not.toThrow();
    expect(() => assertEphemeral({}, 'npipe:////./pipe/docker_engine')).not.toThrow();
  });

  test('refuses a Docker elsewhere, such as the server', () => {
    expect(() => assertEphemeral({ DOCKER_HOST: 'ssh://deploy@server' }, '')).toThrow(
      /only on the Docker of this computer/,
    );
    expect(() =>
      assertEphemeral({ DOCKER_HOST: 'tcp://10.0.0.5:2376' }, 'unix:///var/run/docker.sock'),
    ).toThrow(/tcp:\/\/10\.0\.0\.5/);
    expect(() => assertEphemeral({}, 'ssh://server')).toThrow(/ssh:\/\/server/);
  });

  test('an empty DOCKER_HOST means the context, and an unknown Docker is refused', () => {
    expect(() => assertEphemeral({ DOCKER_HOST: '' }, 'ssh://server')).toThrow(/ssh:\/\/server/);
    expect(() => assertEphemeral({}, '')).toThrow(/cannot tell which Docker/);
  });

  test('every Compose call names the chaos project, whatever the environment says', () => {
    const env: NodeJS.ProcessEnv = {
      COMPOSE_PROJECT_NAME: 'dawwen-dev',
      COMPOSE_PROFILES: 'browser',
      COMPOSE_FILE: 'other.yml',
      PATH: '/bin',
    };
    expect(chaosCompose(['down', '--volumes'], env)).toEqual([
      '--project-name',
      'dawwen-chaos',
      'down',
      '--volumes',
    ]);
    expect(env).toEqual({ PATH: '/bin' });
  });

  test('its project and network are those of compose.chaos.yml, which publishes no port', () => {
    const file = parse(
      readFileSync(
        resolve(import.meta.dirname, '../../../infra/compose/compose.chaos.yml'),
        'utf8',
      ),
    ) as { name: string; services: Record<string, { ports?: unknown; profiles?: string[] }> };
    expect(file.name).toBe(CHAOS_PROJECT);
    expect(BACKEND_NETWORK).toBe('dawwen-chaos_backend');
    expect(Object.values(file.services).filter((service) => service.ports)).toEqual([]);
    // The only service of compose.e2e.yml that publishes ports stays off.
    expect(file.services.edge?.profiles).toEqual(['browser']);
  });

  test('SQL runs as postgres over the socket and stops at the first error', () => {
    const { calls, docker } = fakeDocker(() => ({ stdout: '1\n2\n\n' }));
    expect(new Stack(docker).sql('SELECT 1', 'chaos')).toEqual(['1', '2']);
    expect(calls).toEqual([
      'compose exec -T postgres psql --no-psqlrc --quiet --tuples-only --no-align --set ON_ERROR_STOP=1 ' +
        '--dbname chaos --command SELECT 1',
    ]);
  });

  test('a failed command throws with what Docker said', () => {
    const { docker } = fakeDocker(() => ({ status: 2, stderr: 'no such service\n' }));
    expect(() => new Stack(docker).stop('nope')).toThrow(
      'docker stop nope failed (2): no such service',
    );
  });

  test('cuts a service off the backend network and puts it back under its name', () => {
    const { calls, docker } = fakeDocker((_, args) =>
      args[0] === 'ps' ? { stdout: 'abc123\n' } : {},
    );
    const stack = new Stack(docker);
    stack.disconnect('postgres');
    stack.connect('postgres');
    expect(calls.filter((call) => call.startsWith('docker'))).toEqual([
      'docker network disconnect dawwen-chaos_backend abc123',
      'docker network connect --alias postgres dawwen-chaos_backend abc123',
    ]);
  });

  test('connecting a service that is already connected is not an error', () => {
    const { docker } = fakeDocker((kind) =>
      kind === 'docker'
        ? { status: 1, stderr: 'endpoint with name x already exists in network' }
        : {},
    );
    expect(() => new Stack(docker).connect('postgres')).not.toThrow();
  });

  test('health is the health check, or the state of a container without one', () => {
    const { docker } = fakeDocker((kind, args) =>
      kind === 'compose'
        ? { stdout: args.includes('gone') ? '' : 'id\n' }
        : { stdout: 'healthy\n' },
    );
    const stack = new Stack(docker);
    expect(stack.health('postgres')).toBe('healthy');
    expect(stack.health('gone')).toBe('missing');
  });

  test('kills with SIGKILL unless told otherwise', () => {
    const { calls, docker } = fakeDocker();
    new Stack(docker).kill('worker');
    expect(calls).toEqual(['compose kill --signal SIGKILL worker']);
  });

  test('quotes SQL literals', () => {
    expect(literal("it's")).toBe("'it''s'");
  });
});

describe('probes', () => {
  test('a probe job takes the policy and dead letters of its queue, and a short expiry when asked', () => {
    const { calls, docker } = fakeDocker(() => ({ stdout: 'job-1\n' }));
    expect(enqueueJob(new Stack(docker), { expireSeconds: 15 })).toBe('job-1');
    const sql = calls[0] ?? '';
    expect(sql).toMatch(
      /INSERT INTO pgboss\.job .*SELECT name, '\{\}'::jsonb, policy, 2, 1, false, 15, dead_letter/s,
    );
    expect(sql).toMatch(/FROM pgboss\.queue WHERE name = 'sync\.window_sweep'/);
  });

  test('reads the state and retries of a job', () => {
    const { docker } = fakeDocker(() => ({ stdout: 'completed|1\n' }));
    expect(jobState(new Stack(docker), 'job-1')).toEqual({ state: 'completed', retries: 1 });
    const { docker: none } = fakeDocker(() => ({ stdout: '' }));
    expect(jobState(new Stack(none), 'job-1')).toBeUndefined();
  });

  test('counts the restarts of each service', () => {
    const { docker } = fakeDocker((kind, args) =>
      kind === 'compose'
        ? { stdout: `${args.at(-1)}-id\n` }
        : { stdout: args.at(-1) === 'api-id' ? '2\n' : '0\n' },
    );
    expect(restartCounts(new Stack(docker), ['api', 'worker'])).toEqual({ api: 2, worker: 0 });
  });
});
