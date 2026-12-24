// SPDX-License-Identifier: AGPL-3.0-only
// The Compose lint of 02-architecture §8.1.2 item 8 (T0.6-17, F0.6 AC 9), over the file Coolify receives:
//
//   pnpm compose:lint                  every resource of infra/coolify
//   pnpm compose:lint <file.yml>...    other Compose files, such as the fixtures of the tests
//
// It checks the hardening baseline of each service (exceptions only through infra/compose/baseline-exemptions.yml),
// what no exemption allows (privileged, host namespaces, the Docker socket, a published port), the connection budget of
// Postgres, the egress layout, and that only `api` holds the JWT signing key (02 §8.4). The layout is what Compose declares: on Coolify every service also joins a network
// that reaches the internet, so egress is really enforced by the firewall of the host (SPIKE-15, docs/ops/host.md).
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { z } from 'zod';
import { SANDBOX_UID, SPOOL_GID, SPOOL_UID } from '@dawwen/core';
import { COMPOSE_DIR, RESOURCES, renderResource } from './coolify.ts';
import { SECRET_VARIABLES } from './compose-env.ts';

const ROOT = resolve(import.meta.dirname, '../..');
const POSTGRES_CONFIG_DIR = join(ROOT, 'infra/postgres/image');
export const EXEMPTIONS_FILE = join(COMPOSE_DIR, 'baseline-exemptions.yml');

/** The keys of 02 §8.1.2 item 1 that every service must have. */
export const BASELINE_KEYS = [
  'user',
  'read_only',
  'cap_drop',
  'cap_add',
  'no-new-privileges',
  'pids_limit',
  'mem_limit',
  'mem_reservation',
  'oom_score_adj',
  'restart',
] as const;
type BaselineKey = (typeof BASELINE_KEYS)[number];

/** Services that reach the internet only through egress-proxy. */
const EGRESS_CLIENTS = ['api', 'worker'];
const EGRESS_PROXY = 'egress-proxy';
const PROXY_URL = `http://${EGRESS_PROXY}:3128`;
/** Services that open files from outside and must have no network and no secrets (02 §8.1.2 item 2). */
const SANDBOXES = ['sandbox', 'sandbox-long'];
/** All a sandbox may be told (apps/sandbox/src/env.ts); none of it is a secret. */
const SANDBOX_SETTINGS = [
  'SANDBOX_LANE',
  'SPOOL_DIR',
  'WORK_DIR',
  'POLL_MS',
  'FFMPEG_PATH',
  'FFPROBE_PATH',
];
/** The one mount of a sandbox: the spool of its lane. */
const SANDBOX_SPOOL = '/spool';
/**
 * The users of the spool (docs/sandbox.md): the worker owns `in/`, each sandbox runs as its own user in the worker's
 * group, and no other service shares that user, so the sandbox's `kill(-1)` and its writes reach only itself.
 */
const WORKER = 'worker';
const WORKER_USER = `${SPOOL_UID}:${SPOOL_GID}`;
const SANDBOX_USER = `${SANDBOX_UID}:${SPOOL_GID}`;
/** Connections kept apart from the pools: 3 for the superuser, 3 for an operator, 3 of margin (02 §8.1.1). */
const RESERVED_CONNECTIONS = 9;
/**
 * Connections a service opens outside `DB_POOL_*`: PowerSync's own pools, a one-shot, a pool fixed in code. Every
 * service that connects to Postgres declares one or the other, so the budget counts all of them.
 */
export const CONNECTIONS_LABEL = 'dawwen.db-connections';
const POSTGRES_URL = /postgres(ql)?:\/\//;

const exemptionsSchema = z.strictObject({
  exemptions: z
    .array(
      z.strictObject({
        service: z.string().min(1),
        key: z.enum(BASELINE_KEYS),
        reason: z.string().min(20),
      }),
    )
    .default([]),
});
export type Exemption = z.infer<typeof exemptionsSchema>['exemptions'][number];

export function loadExemptions(file = EXEMPTIONS_FILE): Exemption[] {
  return exemptionsSchema.parse(parse(readFileSync(file, 'utf8')) ?? {}).exemptions;
}

interface Service {
  image?: string;
  user?: string | number;
  read_only?: boolean;
  cap_drop?: string[];
  cap_add?: string[];
  security_opt?: string[];
  pids_limit?: number;
  mem_limit?: string | number;
  mem_reservation?: string | number;
  oom_score_adj?: number;
  restart?: string;
  privileged?: boolean;
  network_mode?: string;
  pid?: string;
  ipc?: string;
  userns_mode?: string;
  ports?: unknown[];
  volumes?: (string | { source?: string; target?: string })[];
  env_file?: unknown;
  secrets?: unknown[];
  cpus?: number | string;
  networks?: string[] | Record<string, unknown>;
  environment?: Record<string, string | number | null> | string[];
  depends_on?: string[] | Record<string, { condition?: string }>;
  command?: string | string[];
  deploy?: { replicas?: number };
  scale?: number;
  labels?: Record<string, string | number> | string[];
}

export interface ComposeFile {
  services: Record<string, Service>;
  networks?: Record<string, { internal?: boolean } | null>;
}

/**
 * Fills `${VAR}`, `${VAR:-default}` and `${VAR:?message}` like Compose. A variable without a value or default becomes
 * empty: the lint needs only the settings, never a secret.
 */
export function interpolate(text: string, env: Record<string, string | undefined>): string {
  return text
    .replace(/\$\$/g, '\0')
    .replace(
      /\$\{(\w+)(?:(:?-)([^}]*)|:?\?[^}]*)?\}/g,
      (_, name: string, operator: string | undefined, fallback: string | undefined) => {
        const value = env[name];
        if (operator === ':-') return value || (fallback ?? '');
        if (operator === '-') return value ?? fallback ?? '';
        return value ?? '';
      },
    )
    .replace(/\0/g, '$$');
}

const environmentOf = (service: Service): Record<string, string> => {
  const { environment } = service;
  if (environment === undefined) return {};
  if (Array.isArray(environment)) {
    return Object.fromEntries(
      environment.map((line): [string, string] => {
        const [key = '', ...value] = line.split('=');
        return [key, value.join('=')];
      }),
    );
  }
  return Object.fromEntries(
    Object.entries(environment).map(([key, value]) => [key, String(value ?? '')]),
  );
};

const labelOf = (service: Service, name: string): string | undefined => {
  const { labels } = service;
  if (Array.isArray(labels)) {
    return labels.find((label) => label.startsWith(`${name}=`))?.slice(name.length + 1);
  }
  const value = labels?.[name];
  return value === undefined ? undefined : String(value);
};

const networksOf = (service: Service): string[] =>
  service.network_mode !== undefined
    ? []
    : Array.isArray(service.networks)
      ? service.networks
      : Object.keys(service.networks ?? { default: null });

/** The setting of a postgres.conf, following its `include` lines; the last value wins, as in Postgres. */
function configSetting(file: string, name: string, directory: string): string | undefined {
  let value: string | undefined;
  for (const line of readFileSync(join(directory, file), 'utf8').split('\n')) {
    const include = /^\s*include\s+'([^']+)'/.exec(line);
    if (include) value = configSetting(include[1] as string, name, directory) ?? value;
    const setting = new RegExp(`^\\s*${name}\\s*=\\s*'?([^'\\s#]+)`).exec(line);
    if (setting) value = setting[1];
  }
  return value;
}

/** max_connections of the postgres service: a `-c` of its command, else its config_file in infra/postgres/image. */
export function maxConnectionsOf(
  postgres: Service,
  directory = POSTGRES_CONFIG_DIR,
): number | undefined {
  const command =
    typeof postgres.command === 'string' ? postgres.command.split(/\s+/) : (postgres.command ?? []);
  const settings = Object.fromEntries(
    command.filter((part) => part.includes('=')).map((part) => part.split('=') as [string, string]),
  );
  if (settings.max_connections !== undefined) return Number(settings.max_connections);
  const config = settings.config_file?.split('/').at(-1);
  const value =
    config === undefined ? undefined : configSetting(config, 'max_connections', directory);
  return value === undefined ? undefined : Number(value);
}

/** Whether the service satisfies a baseline key; undefined means it does not apply. */
function hasKey(key: BaselineKey, name: string, service: Service, oneShots: Set<string>): boolean {
  switch (key) {
    case 'user':
      return service.user !== undefined && !/^(0|root)(:|$)/.test(String(service.user));
    case 'read_only':
      return service.read_only === true;
    case 'cap_drop':
      return (service.cap_drop ?? []).map((cap) => cap.toUpperCase()).includes('ALL');
    case 'cap_add':
      return (service.cap_add ?? []).length === 0;
    case 'no-new-privileges':
      return (service.security_opt ?? []).some((option) =>
        /^no-new-privileges(:true)?$/.test(option),
      );
    case 'pids_limit':
      return typeof service.pids_limit === 'number' && service.pids_limit > 0;
    case 'mem_limit':
      return service.mem_limit !== undefined;
    case 'mem_reservation':
      return service.mem_reservation !== undefined;
    case 'oom_score_adj':
      return typeof service.oom_score_adj === 'number';
    case 'restart':
      return service.restart === (oneShots.has(name) ? 'no' : 'unless-stopped');
  }
}

const KEY_PROBLEMS: Record<BaselineKey, string> = {
  user: 'runs as root or has no `user:`',
  read_only: 'has no `read_only: true`',
  cap_drop: 'does not drop all capabilities (`cap_drop: [ALL]`)',
  cap_add: 'adds capabilities (`cap_add`)',
  'no-new-privileges': 'has no `security_opt: [no-new-privileges:true]`',
  pids_limit: 'has no `pids_limit`',
  mem_limit: 'has no `mem_limit`',
  mem_reservation: 'has no `mem_reservation`',
  oom_score_adj: 'has no `oom_score_adj`',
  restart: 'has no `restart: unless-stopped` (`"no"` for a one-shot)',
};

export interface LintOptions {
  exemptions?: Exemption[];
  /** The file before its variables were filled, to see which variables a value passes on. */
  raw?: ComposeFile;
  /** Where the config_file of the postgres service is found. */
  postgresConfigDir?: string;
}

/** Every problem of the file, each starting with the name of its service. */
export function lintCompose(file: ComposeFile, options: LintOptions = {}): string[] {
  const { exemptions = [], postgresConfigDir = POSTGRES_CONFIG_DIR, raw } = options;
  const problems: string[] = [];
  const services = file.services;
  const internal = (network: string) => file.networks?.[network]?.internal === true;
  const oneShots = new Set(
    Object.values(services).flatMap((service) =>
      Array.isArray(service.depends_on)
        ? []
        : Object.entries(service.depends_on ?? {})
            .filter(([, { condition }]) => condition === 'service_completed_successfully')
            .map(([name]) => name),
    ),
  );

  for (const exemption of exemptions) {
    const service = services[exemption.service];
    if (service === undefined) {
      problems.push(
        `${exemption.service}: has an exemption for ${exemption.key}, but there is no such service`,
      );
    } else if (hasKey(exemption.key, exemption.service, service, oneShots)) {
      problems.push(
        `${exemption.service}: has an exemption for ${exemption.key} that it does not need`,
      );
    }
  }

  for (const [name, service] of Object.entries(services)) {
    const exempt = new Set(exemptions.filter((e) => e.service === name).map((e) => e.key));
    for (const key of BASELINE_KEYS) {
      if (!exempt.has(key) && !hasKey(key, name, service, oneShots)) {
        problems.push(`${name}: ${KEY_PROBLEMS[key]} and no exemption`);
      }
    }

    // Never allowed, with or without an exemption (02 §8.1.2 item 1).
    if (service.privileged === true) problems.push(`${name}: is privileged`);
    for (const key of ['network_mode', 'pid', 'ipc', 'userns_mode'] as const) {
      if (service[key] === 'host')
        problems.push(`${name}: uses the ${key === 'network_mode' ? 'network' : key} of the host`);
    }
    if ((service.security_opt ?? []).some((option) => option.includes('unconfined'))) {
      problems.push(`${name}: turns off seccomp or AppArmor`);
    }
    const sources = (service.volumes ?? []).map((volume) =>
      typeof volume === 'string' ? volume.split(':')[0] : volume.source,
    );
    if (sources.some((source) => source?.endsWith('docker.sock')))
      problems.push(`${name}: mounts the Docker socket`);
    if ((service.ports ?? []).length > 0) {
      problems.push(
        name === 'postgres'
          ? `${name}: publishes a port; Postgres is never reachable from outside the stack (F0.6 AC 5)`
          : `${name}: publishes a port; Coolify's proxy reaches services through their domain`,
      );
    }

    // The users of the spool.
    const user = service.user === undefined ? undefined : String(service.user);
    if (SANDBOXES.includes(name)) {
      if (user !== SANDBOX_USER)
        problems.push(
          `${name}: runs as ${user ?? 'the user of the image'}; a sandbox runs as ${SANDBOX_USER}, its own user in the group of the spool`,
        );
    } else if (user?.split(':')[0] === String(SANDBOX_UID)) {
      problems.push(`${name}: runs as ${SANDBOX_UID}, the user of the sandboxes; only they may`);
    }
    if (name === WORKER && user !== WORKER_USER) {
      problems.push(
        `${name}: runs as ${user ?? 'the user of the image'}; the worker runs as ${WORKER_USER}, the owner of in/ of the spool`,
      );
    }

    // Egress (02 §8.1.2 item 7).
    const networks = networksOf(service);
    if (SANDBOXES.includes(name)) {
      if (service.network_mode !== 'none')
        problems.push(`${name}: has a network; a sandbox needs network_mode: none`);
      const secrets = Object.keys(environmentOf(service)).filter(
        (key) =>
          SECRET_VARIABLES.includes(key) || /PASSWORD|SECRET|TOKEN|_KEY$|DATABASE_URL/.test(key),
      );
      if (secrets.length > 0)
        problems.push(`${name}: gets secrets (${secrets.join(', ')}); a sandbox gets none`);
      const others = Object.keys(environmentOf(service)).filter(
        (key) => !SANDBOX_SETTINGS.includes(key) && !secrets.includes(key),
      );
      if (others.length > 0 || service.env_file !== undefined || service.secrets !== undefined) {
        problems.push(
          `${name}: gets ${[...others, ...(service.env_file === undefined ? [] : ['an env_file']), ...(service.secrets === undefined ? [] : ['secrets'])].join(', ')}; a sandbox gets only ${SANDBOX_SETTINGS.join(', ')}`,
        );
      }
      const mounts = (service.volumes ?? []).map((volume) =>
        typeof volume === 'string' ? volume.split(':')[1] : volume.target,
      );
      if (mounts.some((target) => target !== SANDBOX_SPOOL) || mounts.length > 1) {
        problems.push(
          `${name}: mounts ${mounts.join(', ')}; a sandbox mounts only the spool of its lane at ${SANDBOX_SPOOL}`,
        );
      }
      if (!(Number(service.cpus) > 0))
        problems.push(`${name}: has no CPU quota (\`cpus\`); a sandbox needs one`);
    } else if (service.network_mode !== undefined && service.network_mode !== 'none') {
      // Another container's network stack, or a network named outside `networks:`: the lint cannot see where it leads.
      problems.push(
        `${name}: uses network_mode: ${service.network_mode}; only \`networks:\` the lint can check, or none`,
      );
    } else if (name !== EGRESS_PROXY) {
      const open = networks.filter((network) => !internal(network));
      if (open.length > 0) {
        problems.push(
          `${name}: is on ${open.join(', ')}, a network with a route to the internet; only ${EGRESS_PROXY} may be`,
        );
      }
    }
    // The key that signs sessions stays in `api` (02 §8.4).
    if (name !== 'api') {
      // Under any name: a value of `${JWT_SIGNING_KEY}` hands over the key as well.
      const signing = Object.entries(environmentOf(raw?.services[name] ?? service))
        .filter(([key, value]) => key.startsWith('JWT_SIGNING_') || value.includes('JWT_SIGNING_'))
        .map(([key]) => key);
      if (signing.length > 0)
        problems.push(`${name}: gets ${signing.join(', ')}; only api may hold the signing key`);
    }
    if (EGRESS_CLIENTS.includes(name)) {
      const proxy = services[EGRESS_PROXY];
      const env = environmentOf(service);
      if (proxy === undefined || !networks.some((network) => networksOf(proxy).includes(network))) {
        problems.push(
          `${name}: shares no network with ${EGRESS_PROXY}, its only way to the internet`,
        );
      }
      if (env.HTTPS_PROXY !== PROXY_URL || env.NODE_USE_ENV_PROXY !== '1') {
        problems.push(
          `${name}: does not send its requests through ${EGRESS_PROXY} (HTTPS_PROXY, NODE_USE_ENV_PROXY)`,
        );
      }
    }
  }
  const proxy = services[EGRESS_PROXY];
  if (proxy !== undefined && networksOf(proxy).every(internal)) {
    problems.push(`${EGRESS_PROXY}: is on no network with a route to the internet`);
  }

  // The connection budget of 02 §8.1.1: the pools of all replicas fit into max_connections - 9.
  const postgres = services.postgres;
  if (postgres !== undefined) {
    const max = maxConnectionsOf(postgres, postgresConfigDir);
    const pools = Object.entries(services).flatMap(([name, service]) => {
      const replicas = service.deploy?.replicas ?? service.scale ?? 1;
      const env = Object.entries(environmentOf(service));
      const declared = env
        .filter(([key]) => key.startsWith('DB_POOL_'))
        .map(([key, value]) => ({ name, key, replicas, size: Number(value) }));
      const label = labelOf(service, CONNECTIONS_LABEL);
      if (label !== undefined) {
        declared.push({ name, key: CONNECTIONS_LABEL, replicas, size: Number(label) });
      }
      if (declared.length === 0 && env.some(([, value]) => POSTGRES_URL.test(value))) {
        problems.push(
          `${name}: connects to Postgres but declares no connections (DB_POOL_* or the label ${CONNECTIONS_LABEL})`,
        );
      }
      return declared;
    });
    for (const pool of pools.filter(({ size }) => !Number.isInteger(size) || size < 0)) {
      problems.push(`${pool.name}: ${pool.key} is not a number of connections`);
    }
    const total = pools.reduce((sum, { size, replicas }) => sum + (size || 0) * replicas, 0);
    if (max === undefined || !Number.isInteger(max)) {
      problems.push('postgres: max_connections is not set');
    } else if (total > max - RESERVED_CONNECTIONS) {
      const users = [...new Set(pools.map(({ name }) => name))].join(', ');
      problems.push(
        `${users}: need ${total} connections (DB_POOL_* and ${CONNECTIONS_LABEL}) over all replicas, more than max_connections - ${RESERVED_CONNECTIONS} = ${max - RESERVED_CONNECTIONS}`,
      );
    }
  }
  return problems;
}

/** Fills the variables in every string of a parsed Compose file. */
function interpolateValues(value: unknown, env: Record<string, string | undefined>): unknown {
  if (typeof value === 'string') return interpolate(value, env);
  if (Array.isArray(value)) return value.map((item) => interpolateValues(item, env));
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, interpolateValues(item, env)]),
    );
  }
  return value;
}

/** Parses a Compose file as written; Compose supports YAML merge keys (`<<: *anchor`). */
export const parseComposeText = (text: string): ComposeFile =>
  parse(text, { merge: true }) as ComposeFile;

/** Parses a Compose file the way Coolify will run it: variables filled from `env`. */
export function readComposeText(
  text: string,
  env: Record<string, string | undefined> = {},
): ComposeFile {
  return interpolateValues(parseComposeText(text), env) as ComposeFile;
}

/** The problems of a Compose file, its variables filled from `env`. */
export const lintComposeText = (
  text: string,
  env: Record<string, string | undefined> = {},
  exemptions: Exemption[] = loadExemptions(),
): string[] => lintCompose(readComposeText(text, env), { exemptions, raw: parseComposeText(text) });

/** The problems of each resource of infra/coolify, as rendered for the Coolify API. */
export function lintResources(): Record<string, string[]> {
  const exemptions = loadExemptions();
  return Object.fromEntries(
    RESOURCES.map((resource) => {
      const rendered = renderResource(resource);
      return [resource, lintComposeText(rendered.compose, rendered.env, exemptions)];
    }),
  );
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const files = process.argv.slice(2);
  const results = files.length
    ? Object.fromEntries(files.map((file) => [file, lintComposeText(readFileSync(file, 'utf8'))]))
    : lintResources();
  for (const [name, problems] of Object.entries(results)) {
    console.log(problems.length === 0 ? `${name}: no problems` : `${name}:`);
    for (const problem of problems) console.error(`  ${problem}`);
    if (problems.length > 0) process.exitCode = 1;
  }
  if (process.exitCode !== 1) {
    console.log(
      'The layout is right. On Coolify, egress also needs the host firewall (docs/ops/host.md).',
    );
  }
}
