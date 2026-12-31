// SPDX-License-Identifier: AGPL-3.0-only
// infra/coolify/env.schema: every variable that Coolify sets, by name, per service of the Compose file, with no value
// (02-architecture §8.4). `pnpm env:example` writes it, `pnpm check:env` fails when it is behind. Restoring to a new
// server, or setting up an environment, starts from this list (docs/ops/secrets.md).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { z } from 'zod';

/** A variable as Compose reads it: `${NAME}`, `${NAME:-default}`, `${NAME:?message}`; `$$` is a literal dollar. */
const REFERENCE = /\$\{(\w+)(?::?[-?][^}]*)?\}/g;

const HEADER = `# Generated from infra/compose/docker-compose.yml and tools/scripts/compose-env.ts by \`pnpm env:example\`.
# Every variable that Coolify sets on the resource of an environment, by service. Names only: the values are in Coolify
# and in the owner's password manager (02-architecture §8.4, docs/ops/secrets.md). Never write a value here.
#
#   plain      not secret: infra/coolify/<resource>.json, the deploy or Compose's default sets it, or the owner
#              in Coolify where a runbook says so (the public JWT keys and their kid)
#   secret     set in Coolify as a locked secret; generated and rotated as docs/ops/secrets.md says
#   generated  written by \`pnpm compose:env\` from files of the repository
#   required   the service does not start without it
#   optional   Compose or the schema has a default, or the service works without it
`;

export interface Flags {
  secret?: boolean;
  generated?: boolean;
}

/**
 * The flags of a variable. `.optional()`, `.nullable()` and `.default()` make a new schema without the meta of the one
 * they wrap, so the flags are looked for on each layer, outermost first.
 */
export function flagsOf(variable: z.ZodType): Flags {
  let schema: z.ZodType = variable;
  for (;;) {
    const { secret, generated } = (schema.meta() ?? {}) as Flags;
    if (secret === true || generated === true) {
      return { ...(secret === true && { secret }), ...(generated === true && { generated }) };
    }
    if (
      schema instanceof z.ZodOptional ||
      schema instanceof z.ZodNullable ||
      schema instanceof z.ZodDefault
    ) {
      schema = schema.unwrap() as z.ZodType;
    } else {
      return {};
    }
  }
}

/** The variables that each service of a Compose file refers to, each once. */
export function variablesByService(compose: string): Map<string, string[]> {
  const { services = {} } = (parse(compose) ?? {}) as { services?: Record<string, unknown> };
  const result = new Map<string, string[]>();
  for (const [service, settings] of Object.entries(services)) {
    const text = JSON.stringify(settings).replace(/\$\$/g, '');
    result.set(service, [
      ...new Set([...text.matchAll(REFERENCE)].map(([, name]) => name as string)),
    ]);
  }
  return result;
}

export function renderEnvSchema(compose: string, schema: z.ZodObject): string {
  const byService = variablesByService(compose);
  const known = schema.shape as Record<string, z.ZodType>;
  const used = new Set([...byService.values()].flat());
  const missing = [...used].filter((name) => !Object.hasOwn(known, name));
  if (missing.length > 0) throw new Error(`Not in compose-env.ts: ${missing.join(', ')}`);
  const unused = Object.keys(known).filter((name) => !used.has(name));
  if (unused.length > 0) throw new Error(`No service uses ${unused.join(', ')}`);
  const describe = (name: string) => {
    const variable = known[name] as z.ZodType;
    const { secret, generated } = flagsOf(variable);
    const kind = secret ? 'secret' : generated ? 'generated' : 'plain';
    return `${name.padEnd(32)} ${kind.padEnd(10)} ${variable.safeParse(undefined).success ? 'optional' : 'required'}`;
  };
  const sections = [...byService]
    .filter(([, names]) => names.length > 0)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([service, names]) => `[${service}]\n${[...names].sort().map(describe).join('\n')}\n`);
  return `${HEADER}\n${sections.join('\n')}`;
}

export const ENV_SCHEMA = 'infra/coolify/env.schema';

export function envSchemaOf(root: string, schema: z.ZodObject): string {
  return renderEnvSchema(
    readFileSync(join(root, 'infra/compose/docker-compose.yml'), 'utf8'),
    schema,
  );
}
