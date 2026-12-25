// SPDX-License-Identifier: AGPL-3.0-only
// `pnpm check:service-env`: every service of the Compose files gets exactly the variables that its code reads.
//
// For each stack (production and staging as Coolify receives them, and the local stacks of compose.dev.yml and
// compose.e2e.yml), and each service built from this repository:
//
//   - every variable of the service's env schema is passed by the Compose file, or kept at its default on purpose
//     (`keep` below, with the reason);
//   - the Compose file passes no variable the schema does not read, except the ones Node reads itself;
//   - the environment the service would get, with the values of .env.example and of the resource definition, passes
//     the schema, so a variable that is needed only outside development (the signing key, the Resend key) is caught.
//
// It reads the files only: no Docker, no network, no secret. The env schemas are those the apps parse at start
// (`parseEnv`, packages/core/src/env.ts).
import { generateKeyPairSync } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parse } from 'yaml';
import { z } from 'zod';
import { COMPOSE_DIR, generatedEnv, renderResource } from './coolify.ts';

const ROOT = resolve(import.meta.dirname, '../..');

/** Read by Node itself, not by the app: the way out through `egress-proxy` (02-architecture §8.1.2 item 7). */
const NODE_VARIABLES = ['NODE_USE_ENV_PROXY', 'HTTPS_PROXY', 'HTTP_PROXY', 'NO_PROXY'] as const;

export type Reader =
  /** An app of apps/: its schema is the export `name` (default `envSchema`) of apps/<app>/src/env.ts. */
  | {
      app: string;
      name?: string;
      /** Variables of the schema that the Compose file leaves at their default, each with the reason. */
      keep?: Record<string, string>;
      node?: boolean;
    }
  /** Variables read by the templates of a directory (`env "NAME"`, `{env.NAME}`, `{$NAME}`), all optional. */
  | { templates: string }
  /** An image that is not built from apps/: it documents its own variables. */
  | { external: string };

const SANDBOX: Reader = {
  app: 'sandbox',
  keep: {
    SPOOL_DIR: 'the spool of the lane is mounted at /spool',
    WORK_DIR: 'the tmpfs of the service is mounted at /work',
    FFMPEG_PATH: 'the ffmpeg of the image',
    FFPROBE_PATH: 'the ffprobe of the image',
    POLL_MS: 'the default interval is the tuned one',
  },
};

/** Every service of every stack. A new service fails the check until it has an entry. */
export const READERS: Record<string, Reader> = {
  api: {
    app: 'api',
    node: true,
    keep: {
      HOST: 'the image listens on every address of the container',
      PORT: 'the health check and the proxy of Coolify use 8080',
      MAIL_FROM: 'the sender of production; a staging sender waits for its domain in Resend',
    },
  },
  migrate: { app: 'api', name: 'migrateEnvSchema' },
  worker: {
    app: 'worker',
    node: true,
    keep: {
      MAIL_FROM: 'the sender of production; a staging sender waits for its domain in Resend',
      MEDIA_SPOOL_DIR: 'both lanes are mounted under /spool',
      ALERT_RULES_DIR: 'the image sets it to /app/alerts',
      RUNBOOK_BASE_URL: 'the runbooks of main on GitHub',
    },
  },
  sandbox: SANDBOX,
  'sandbox-long': SANDBOX,
  web: { templates: 'infra/web' },
  postgres: { external: 'the image of infra/postgres/image reads the passwords of the roles' },
  powersync: { external: 'PowerSync, configured by infra/powersync/service.yaml' },
  'powersync-compact': { external: 'PowerSync, configured by infra/powersync/service.yaml' },
  objectstore: { external: 'Garage' },
  'egress-proxy': { external: 'Squid, configured by infra/egress' },
  // TODO(T9.3-01): the bridge gets an env schema of its own.
  'whatsapp-bridge': { external: 'no image yet' },
  edge: { external: 'the Caddy of the web image, browser tests only' },
  'csp-reports': { external: 'a script of compose.e2e.yml, browser tests only' },
};

/** Replaces the `${…}` of a Compose value as Compose does; `missing` lists the required ones without a value. */
export function interpolate(
  value: string,
  variables: Record<string, string | undefined>,
): { value: string; missing: string[] } {
  const missing: string[] = [];
  const result = value.replace(
    /\$\$|\$\{(\w+)(?:(:?)([-?])([^}]*))?\}/g,
    (match, name: string | undefined, colon: string, operator: string, word: string) => {
      if (name === undefined) return '$';
      const given = variables[name];
      const set = colon === ':' ? given !== undefined && given !== '' : given !== undefined;
      if (set) return given as string;
      if (operator === '-') return word;
      if (operator === '?') missing.push(name);
      return '';
    },
  );
  return { value: result, missing };
}

type Environment = Record<string, string>;

/** The `environment` of each service, merged over the files as Compose merges it (later files win per variable). */
export function environmentsOf(files: readonly string[]): Map<string, Environment> {
  const result = new Map<string, Environment>();
  for (const text of files) {
    // `!override` and `!reset` of the overlays apply to other keys than `environment`, so they are read as plain values.
    const { services = {} } = (parse(text, { logLevel: 'error' }) ?? {}) as {
      services?: Record<string, { environment?: unknown } | null>;
    };
    for (const [service, settings] of Object.entries(services)) {
      const environment = result.get(service) ?? {};
      // A list (`KEY=value`) or a map whose values are strings, numbers, booleans or null.
      const given = (settings?.environment ?? {}) as
        string[] | Record<string, string | number | boolean | null>;
      const pairs = Array.isArray(given)
        ? given.map((line) => {
            const [key = '', ...rest] = line.split('=');
            return [key, rest.join('=')] as const;
          })
        : Object.entries(given).map(([key, value]) => [key, String(value ?? '')] as const);
      for (const [key, value] of pairs) environment[key] = value;
      result.set(service, environment);
    }
  }
  return result;
}

/** The variables of an env file such as infra/compose/.env.example; comments and blank lines are skipped. */
export function readEnvFile(text: string): Environment {
  const result: Environment = {};
  for (const line of text.split('\n')) {
    const match = /^([A-Za-z_]\w*)=(.*)$/.exec(line.trim());
    if (match) result[match[1] as string] = match[2] as string;
  }
  return result;
}

/** The variables that the templates of a directory read. */
export function templateVariables(dir: string): string[] {
  const names = new Set<string>();
  const visit = (path: string) => {
    for (const entry of readdirSync(path, { withFileTypes: true })) {
      const full = join(path, entry.name);
      if (entry.isDirectory()) visit(full);
      else {
        const text = readFileSync(full, 'utf8');
        for (const match of text.matchAll(/\benv\s+"(\w+)"|\{env\.(\w+)\}|\{\$(\w+)\}/g)) {
          names.add(match.slice(1).find(Boolean) as string);
        }
      }
    }
  };
  visit(dir);
  return [...names].sort();
}

export interface Subject {
  /** `production web`, for the messages. */
  label: string;
  environment: Environment;
  schema: z.ZodObject;
  keep?: Record<string, string>;
  node?: boolean;
  /** The values `${…}` stand for in this stack. */
  variables: Record<string, string | undefined>;
}

/** What is wrong with the environment one service gets; empty when nothing is. */
export function checkService({
  label,
  environment,
  schema,
  keep = {},
  node = false,
  variables,
}: Subject): string[] {
  const problems: string[] = [];
  const read = Object.keys(schema.shape);
  const passed = Object.keys(environment);
  for (const name of passed) {
    if (read.includes(name)) continue;
    if (node && (NODE_VARIABLES as readonly string[]).includes(name)) continue;
    problems.push(`${label}: passes ${name}, which its env schema does not read`);
  }
  for (const name of read) {
    if (passed.includes(name)) {
      if (Object.hasOwn(keep, name)) problems.push(`${label}: passes ${name}, kept at its default`);
    } else if (!Object.hasOwn(keep, name)) {
      problems.push(`${label}: does not pass ${name}; pass it, or keep its default with a reason`);
    }
  }
  for (const name of Object.keys(keep)) {
    if (!read.includes(name))
      problems.push(`${label}: keeps ${name}, which its schema does not have`);
  }

  // What the service would get, read as `parseEnv` reads it: an empty value is not set.
  const values: Environment = {};
  for (const [name, raw] of Object.entries(environment)) {
    const { value, missing } = interpolate(raw, variables);
    for (const variable of missing) problems.push(`${label}: ${name} needs \${${variable}}`);
    if (value.trim()) values[name] = value;
  }
  const result = schema.safeParse(values);
  if (!result.success) {
    for (const { path, message } of result.error.issues) {
      const name = path.join('.');
      problems.push(
        `${label}: ${name} ${name in values ? `is not valid: ${message}` : 'is needed'}`,
      );
    }
  }
  return problems;
}

/** A signing key of the right form, made now: .env.example cannot hold one. */
function signingKeySample(): string {
  return generateKeyPairSync('rsa', { modulusLength: 2048 })
    .privateKey.export({ type: 'pkcs8', format: 'pem' })
    .toString();
}

interface Stack {
  name: string;
  environments: Map<string, Environment>;
  variables: Record<string, string | undefined>;
}

function stacks(): Stack[] {
  const example = readEnvFile(readFileSync(join(COMPOSE_DIR, '.env.example'), 'utf8'));
  const read = (file: string) => readFileSync(join(COMPOSE_DIR, file), 'utf8');
  // Only what Coolify would hold: the resource's variables, the version of the deploy, and the secrets and owner-set
  // variables the render names (with placeholders of .env.example). A required variable that none of them supplies
  // shows as missing, instead of being hidden by its example.
  const deployed = (resource: string, name: string): Stack => {
    const rendered = renderResource(resource, {});
    const held = [...rendered.secrets, ...rendered.owner, 'DAWWEN_IMAGE_TAG'];
    return {
      name,
      environments: environmentsOf([rendered.compose]),
      variables: {
        ...Object.fromEntries(held.map((key) => [key, example[key]])),
        ...rendered.env,
        JWT_SIGNING_KEY_PEM: signingKeySample(),
      },
    };
  };
  const local = (name: string, overlay: string): Stack => ({
    name,
    environments: environmentsOf([read('docker-compose.yml'), read(overlay)]),
    variables: { ...example, ...generatedEnv() },
  });
  return [
    deployed('dawwen-prod', 'production'),
    deployed('dawwen-staging', 'staging'),
    // `pnpm dev:compose up` and `pnpm e2e:compose`, with the values of .env.example (tools/scripts/local-compose.ts).
    local('dev', 'compose.dev.yml'),
    local('e2e', 'compose.e2e.yml'),
  ];
}

async function schemaOf(
  reader: Reader,
): Promise<Omit<Subject, 'label' | 'environment' | 'variables'>> {
  if ('templates' in reader) {
    const names = templateVariables(join(ROOT, reader.templates));
    return {
      schema: z.object(Object.fromEntries(names.map((name) => [name, z.string().optional()]))),
    };
  }
  if ('external' in reader) throw new Error('external');
  // Read like `pnpm env:example` does: tools may not import an app.
  const source = pathToFileURL(join(ROOT, 'apps', reader.app, 'src/env.ts')).href;
  const module = (await import(source)) as Record<string, unknown>;
  const schema = module[reader.name ?? 'envSchema'];
  // `superRefine` keeps the object, and its shape, intact.
  if (typeof schema !== 'object' || schema === null || !('shape' in schema)) {
    throw new Error(
      `apps/${reader.app}/src/env.ts: ${reader.name ?? 'envSchema'} is not an object`,
    );
  }
  return { schema: schema as z.ZodObject, keep: reader.keep ?? {}, node: reader.node ?? false };
}

export async function checkStacks(): Promise<string[]> {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const { name, environments, variables } of stacks()) {
    for (const [service, environment] of environments) {
      seen.add(service);
      const reader = READERS[service];
      if (reader === undefined) {
        problems.push(`${name} ${service}: not in READERS of tools/scripts/service-env.ts`);
        continue;
      }
      if ('external' in reader) continue;
      const subject = await schemaOf(reader);
      problems.push(
        ...checkService({ ...subject, label: `${name} ${service}`, environment, variables }),
      );
    }
  }
  for (const service of Object.keys(READERS)) {
    if (!seen.has(service)) problems.push(`${service}: in READERS, but no Compose file has it`);
  }
  return problems;
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const problems = await checkStacks();
  for (const problem of problems) console.error(problem);
  if (problems.length > 0) {
    console.error('Fix infra/compose or the env schema of the app (docs/infra.md, "Variables").');
    process.exitCode = 1;
  } else {
    console.log('Every service gets the variables its env schema reads.');
  }
}
