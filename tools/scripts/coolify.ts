// SPDX-License-Identifier: AGPL-3.0-only
// Turns the Coolify resource definitions of infra/coolify into what the Coolify API receives (docs/infra.md):
//
//   pnpm coolify:render dawwen-staging   JSON: the Compose file, the domains and the variables that are not secret
//   pnpm compose:env                     the generated variables, as lines for an env file
//
// Nothing here reads or prints a secret: the Compose file keeps its `${VAR}` references, and secrets are set in Coolify.
// The one exception is volume sources, which Coolify refuses with `${`: the render writes the resource's own (not
// secret) values there.
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Document, isMap, isScalar, isSeq, parseDocument } from 'yaml';
import { z } from 'zod';
import { composeEnvSchema, GENERATED_VARIABLES, SECRET_VARIABLES } from './compose-env.ts';

const ROOT = resolve(import.meta.dirname, '../..');
export const COMPOSE_DIR = join(ROOT, 'infra/compose');
const RESOURCE_DIR = join(ROOT, 'infra/coolify');

/** Only these services get a domain, so only they are reachable through Coolify's proxy (02-architecture §8.1). */
export const PUBLIC_SERVICES = ['web', 'api', 'powersync', 'objectstore'] as const;

const resourceSchema = z.strictObject({
  $comment: z.string(),
  project: z.string().regex(/^dawwen-[a-z]+$/),
  environment: z.string().min(1),
  compose: z.array(z.string().regex(/^[\w.-]+\.yml$/)).min(1),
  domains: z.partialRecord(z.enum(PUBLIC_SERVICES), z.string()),
  env: z.record(z.string(), z.string()),
  defaults: z.record(z.string(), z.string()),
});

export type Resource = z.infer<typeof resourceSchema>;

export const RESOURCES = ['dawwen-prod', 'dawwen-staging'] as const;

export function loadResource(name: string): Resource {
  if (!(RESOURCES as readonly string[]).includes(name)) {
    throw new Error(`Unknown resource "${name}". Known: ${RESOURCES.join(', ')}`);
  }
  return resourceSchema.parse(JSON.parse(readFileSync(join(RESOURCE_DIR, `${name}.json`), 'utf8')));
}

/** Replaces `${NAME}` with the variable of the render, else the resource's default; a name with neither fails. */
export function fill(
  text: string,
  defaults: Record<string, string>,
  variables: Record<string, string | undefined>,
): string {
  return text.replace(/\$\{(\w+)\}/g, (_, name: string) => {
    const value = variables[name] || defaults[name];
    if (value === undefined) throw new Error(`\${${name}} has no value and no default`);
    return value;
  });
}

/** The variables that come from files of the repository: the PowerSync settings and streams, Squid and its allow-list. */
export function generatedEnv(root = ROOT): Record<string, string> {
  const base64 = (path: string) => readFileSync(join(root, path)).toString('base64');
  return {
    POWERSYNC_CONFIG_B64: base64('infra/powersync/service.yaml'),
    POWERSYNC_SYNC_CONFIG_B64: base64('infra/powersync/sync.yaml'),
    EGRESS_SQUID_CONFIG_B64: base64('infra/egress/squid.conf'),
    EGRESS_ALLOWLIST_B64: base64('infra/egress/allowlist.txt'),
  };
}

function readCompose(dir: string, file: string): Document {
  const document = parseDocument(readFileSync(join(dir, file), 'utf8'));
  if (document.errors.length > 0) throw new Error(`${file}: ${document.errors[0]?.message}`);
  return document;
}

/**
 * The first Compose file with the settings of the others, as text with every `${VAR}` and comment in place.
 *
 * Not `docker compose config --no-interpolate`: it rewrites a bind source that starts with `${...}` into a path of the
 * computer it runs on. An overlay may therefore only replace single values of services the first file defines, which
 * is all compose.staging.yml does; anything else fails, so the result always equals Docker's own merge (tested).
 */
export function mergeCompose(files: readonly string[], dir = COMPOSE_DIR): string {
  const [first, ...rest] = files;
  if (first === undefined) throw new Error('No Compose file');
  const base = readCompose(dir, first);
  for (const file of rest) {
    const services = readCompose(dir, file).get('services');
    if (!isMap(services)) throw new Error(`${file}: no services`);
    for (const { key: service, value: settings } of services.items) {
      const name = String(isScalar(service) ? service.value : service);
      if (!base.hasIn(['services', name])) throw new Error(`${file}: ${name} is not in ${first}`);
      if (!isMap(settings)) throw new Error(`${file}: ${name} has no settings`);
      for (const { key, value } of settings.items) {
        const setting = String(isScalar(key) ? key.value : key);
        if (!isScalar(value))
          throw new Error(`${file}: ${name}.${setting} may only be a single value`);
        base.setIn(['services', name, setting], value);
      }
    }
  }
  return base.toString({ lineWidth: 0 });
}

/**
 * Writes the values of `env` into the sources of bind mounts: Coolify 4.7.13 refuses a volume source with `${`, which it
 * counts as possible command injection (seen 2026-12-26, T0.6-09). Only `${NAME}`, `${NAME:?…}` and `${NAME:-…}` of a
 * variable the render sets are replaced; anything else left in a source fails here rather than in Coolify.
 */
export function pinVolumeSources(compose: string, env: Record<string, string>): string {
  const document = parseDocument(compose);
  const services = document.get('services');
  if (!isMap(services)) throw new Error('The Compose file has no services');
  let pinnedAny = false;
  for (const { key: service, value: settings } of services.items) {
    const volumes = isMap(settings) ? settings.get('volumes') : undefined;
    if (!isSeq(volumes)) continue;
    for (const [index, volume] of volumes.items.entries()) {
      // Long syntax (`source:`) or short syntax (`source:target`).
      const source = isMap(volume)
        ? volume.get('source')
        : isScalar(volume)
          ? volume.value
          : undefined;
      if (typeof source !== 'string' || !source.includes('${')) continue;
      const pinned = source.replace(/\$\{(\w+)(?::?[?-][^}]*)?\}/g, (whole, name: string) => {
        const value = env[name];
        if (value === undefined)
          throw new Error(`${String(service)}: ${whole} in a volume source has no value`);
        return value;
      });
      if (pinned.includes('${')) throw new Error(`${String(service)}: ${source} cannot be pinned`);
      if (isMap(volume)) volume.set('source', pinned);
      else volumes.set(index, pinned);
      pinnedAny = true;
    }
  }
  return pinnedAny ? document.toString({ lineWidth: 0 }) : compose;
}

export interface Rendered {
  project: string;
  environment: string;
  /** The Compose file for `PATCH /services/{uuid}` (`docker_compose_raw`, base64 there; SPIKE-15). */
  compose: string;
  /** One entry per public service, for the `urls` of the same call. */
  urls: { name: string; url: string }[];
  /** Variables to set on the resource that are not secret. */
  env: Record<string, string>;
  /** Variables that must already be set on the resource, as secrets. */
  secrets: string[];
  /** Required variables that are not secret, but that the owner sets in Coolify: neither the resource nor the deploy does. */
  owner: string[];
}

/** Set by the deploy itself (02-architecture §8.5), so never by the owner. */
const DEPLOY_VARIABLES = ['DAWWEN_IMAGE_TAG'];

export function renderResource(
  name: string,
  variables: Record<string, string | undefined> = process.env,
  merge = mergeCompose,
): Rendered {
  return renderDefinition(name, loadResource(name), variables, merge);
}

export function renderDefinition(
  name: string,
  resource: Resource,
  variables: Record<string, string | undefined>,
  merge: typeof mergeCompose,
): Rendered {
  const known = new Set(Object.keys(composeEnvSchema.shape));
  const env: Record<string, string> = { ...generatedEnv() };
  for (const [key, value] of Object.entries(resource.env)) {
    if (!known.has(key)) throw new Error(`${name}: ${key} is not a variable of the Compose file`);
    if (SECRET_VARIABLES.includes(key) || GENERATED_VARIABLES.includes(key)) {
      throw new Error(`${name}: ${key} may not be written in a resource definition`);
    }
    env[key] = fill(value, resource.defaults, variables);
  }
  return {
    project: resource.project,
    environment: resource.environment,
    compose: pinVolumeSources(merge(resource.compose), env),
    urls: Object.entries(resource.domains).map(([service, url]) => ({
      name: service,
      url: fill(url, resource.defaults, variables),
    })),
    env,
    secrets: SECRET_VARIABLES,
    owner: Object.entries(composeEnvSchema.shape)
      .filter(
        ([key, schema]) =>
          !schema.safeParse(undefined).success &&
          !Object.hasOwn(env, key) &&
          !SECRET_VARIABLES.includes(key) &&
          !DEPLOY_VARIABLES.includes(key),
      )
      .map(([key]) => key),
  };
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [command, name] = process.argv.slice(2);
  if (command === 'env') {
    for (const [key, value] of Object.entries(generatedEnv())) console.log(`${key}=${value}`);
  } else if (command === 'render' && name !== undefined) {
    console.log(JSON.stringify(renderResource(name), null, 2));
  } else {
    console.error(`Usage: coolify.ts env | coolify.ts render <${RESOURCES.join('|')}>`);
    process.exitCode = 1;
  }
}
