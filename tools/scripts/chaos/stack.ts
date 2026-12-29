// SPDX-License-Identifier: AGPL-3.0-only
// The ephemeral stack of the chaos scripts (infra/compose/compose.chaos.yml, 06-quality §2.7) and what a scenario may
// do to it: stop, kill, pause and cut off services, run SQL and commands inside them. Everything goes through
// `docker compose` of this checkout on the Docker of this computer; `assertEphemeral` refuses any other Docker, so no
// scenario can reach staging or production (D-023).
import { captureLocalCompose } from '../local-compose.ts';
import { spawnSync } from 'node:child_process';

export const CHAOS_OVERLAYS = ['compose.e2e.yml', 'compose.chaos.yml'] as const;
/** `name:` of compose.chaos.yml; Compose prefixes networks and volumes with it. */
export const CHAOS_PROJECT = 'dawwen-chaos';
/** The internal network that every service of the stack talks over (docker-compose.yml). */
export const BACKEND_NETWORK = `${CHAOS_PROJECT}_backend`;

export interface CommandResult {
  status: number;
  stdout: string;
  stderr: string;
  /** Killed after its `timeoutMs`. */
  timedOut?: boolean;
}

export interface RunOptions {
  /** Kill the command after this long and return `timedOut`, so no probe outlasts the budget that waits for it. */
  timeoutMs?: number | undefined;
}

/** Runs `docker compose <args>` (kind `compose`) or `docker <args>` (kind `docker`) and returns what it printed. */
export type Docker = (
  kind: 'compose' | 'docker',
  args: readonly string[],
  options?: RunOptions,
) => CommandResult;

/**
 * Variables that would point Compose at another project or start services that publish ports. The project is named on
 * every call instead, so a `COMPOSE_PROJECT_NAME` of a development stack can never send a kill or a `down --volumes`
 * there.
 */
const COMPOSE_OVERRIDES = ['COMPOSE_PROJECT_NAME', 'COMPOSE_PROFILES', 'COMPOSE_FILE'] as const;

/** The arguments of `docker compose` for the chaos stack, and nothing of the environment that could redirect them. */
export function chaosCompose(
  args: readonly string[],
  env: NodeJS.ProcessEnv = process.env,
): string[] {
  for (const name of COMPOSE_OVERRIDES) delete env[name];
  return ['--project-name', CHAOS_PROJECT, ...args];
}

export const localDocker: Docker = (kind, args, { timeoutMs } = {}) => {
  if (kind === 'compose')
    return captureLocalCompose(CHAOS_OVERLAYS, chaosCompose(args), { timeoutMs });
  const { status, stdout, stderr, error } = spawnSync('docker', args, {
    encoding: 'utf8',
    ...(timeoutMs === undefined ? {} : { timeout: timeoutMs, killSignal: 'SIGKILL' }),
  });
  if (error && (error as NodeJS.ErrnoException).code === 'ETIMEDOUT') {
    return { status: 124, stdout: stdout ?? '', stderr: stderr ?? '', timedOut: true };
  }
  if (error) throw error;
  return { status: status ?? 1, stdout, stderr };
};

/**
 * Refuses a Docker that is not this computer's: a `DOCKER_HOST` over TCP or SSH, or a context that points elsewhere.
 * The chaos scripts stop and kill services; on the server that would be production (06-quality §2.7).
 */
export function assertEphemeral(env: NodeJS.ProcessEnv, contextEndpoint: string): void {
  // Docker takes an empty DOCKER_HOST for none and uses the context.
  const host = env.DOCKER_HOST || contextEndpoint;
  if (host === '') {
    throw new Error(
      'The chaos scripts cannot tell which Docker they would use (docker context inspect failed).',
    );
  }
  if (!host.startsWith('unix://') && !host.startsWith('npipe://')) {
    throw new Error(
      `The chaos scripts run only on the Docker of this computer, not on ${host} (06-quality §2.7).`,
    );
  }
}

/** The endpoint of the current Docker context, such as `unix:///var/run/docker.sock`. */
export function contextEndpoint(docker: Docker): string {
  const { status, stdout } = docker('docker', [
    'context',
    'inspect',
    '--format',
    '{{.Endpoints.docker.Host}}',
  ]);
  return status === 0 ? stdout.trim() : '';
}

export class CommandError extends Error {
  constructor(
    readonly args: readonly string[],
    readonly result: CommandResult,
  ) {
    super(`docker ${args.join(' ')} failed (${result.status}): ${result.stderr.trim()}`);
  }
}

/** Quotes a value for a SQL literal. */
export const literal = (value: string) => `'${value.replaceAll("'", "''")}'`;

export class Stack {
  constructor(readonly docker: Docker) {}

  compose(args: readonly string[]): string {
    const result = this.docker('compose', args);
    if (result.status !== 0) throw new CommandError(args, result);
    return result.stdout;
  }

  /** Like `compose`, but returns the failure instead of throwing it. */
  tryCompose(args: readonly string[], options?: RunOptions): CommandResult {
    return this.docker('compose', args, options);
  }

  /** Starts what is not running and waits until every service with a health check is healthy. */
  up(build: boolean): void {
    this.compose(['up', '--detach', '--wait', ...(build ? ['--build'] : [])]);
  }

  down(): void {
    this.compose(['down', '--volumes', '--remove-orphans']);
  }

  stop(service: string): void {
    this.compose(['stop', service]);
  }

  start(service: string): void {
    this.compose(['start', service]);
  }

  /** SIGKILL by default: no shutdown hook runs, as in an OOM kill or a power cut. */
  kill(service: string, signal = 'SIGKILL'): void {
    this.compose(['kill', '--signal', signal, service]);
  }

  restart(service: string): void {
    this.compose(['restart', service]);
  }

  /** The container of a service, empty when it has none. */
  container(service: string): string {
    return this.compose(['ps', '--all', '--quiet', service]).trim();
  }

  /** `healthy`, `unhealthy`, `starting`, or the state (`running`, `exited`) of a container without a health check. */
  health(service: string): string {
    const id = this.container(service);
    if (id === '') return 'missing';
    const { status, stdout } = this.docker('docker', [
      'inspect',
      '--format',
      '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}',
      id,
    ]);
    return status === 0 ? stdout.trim() : 'missing';
  }

  /** Takes the service off the backend network: its connections hang instead of being refused, as in a lost route. */
  disconnect(service: string): void {
    const args = ['network', 'disconnect', BACKEND_NETWORK, this.container(service)];
    const result = this.docker('docker', args);
    if (result.status !== 0) throw new CommandError(args, result);
  }

  /** Puts it back under its service name; a service that is already connected is left as it is. */
  connect(service: string): void {
    const id = this.container(service);
    const args = ['network', 'connect', '--alias', service, BACKEND_NETWORK, id];
    const result = this.docker('docker', args);
    if (result.status !== 0 && !/already exists|already attached/i.test(result.stderr)) {
      throw new CommandError(args, result);
    }
  }

  /** Runs a command in the running container of the service. */
  exec(service: string, command: readonly string[], options: { user?: string } = {}): string {
    return this.compose([
      'exec',
      '-T',
      ...(options.user ? ['--user', options.user] : []),
      service,
      ...command,
    ]);
  }

  tryExec(service: string, command: readonly string[], options?: RunOptions): CommandResult {
    return this.tryCompose(['exec', '-T', service, ...command], options);
  }

  /** SQL as `postgres` over the socket (peer authentication); returns the rows, one per line, columns split by `|`. */
  sql(statement: string, database = 'dawwen'): string[] {
    const out = this.exec('postgres', [
      'psql',
      '--no-psqlrc',
      '--quiet',
      '--tuples-only',
      '--no-align',
      '--set',
      'ON_ERROR_STOP=1',
      '--dbname',
      database,
      '--command',
      statement,
    ]);
    return out.split('\n').filter((line) => line !== '');
  }

  /** One value of one row. */
  value(statement: string, database = 'dawwen'): string {
    return this.sql(statement, database)[0] ?? '';
  }

  /** Logs of a service since a moment (RFC 3339), for what a container says about a fault. */
  logs(service: string, since?: string): string {
    return this.compose(['logs', '--no-color', ...(since ? ['--since', since] : []), service]);
  }
}
