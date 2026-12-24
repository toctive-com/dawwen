// SPDX-License-Identifier: AGPL-3.0-only
// Generates apps/*/.env.example from each app's env schema, and infra/compose/.env.example and infra/coolify/env.schema
// from the variables of the Compose file. With --check it fails on drift instead.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { z } from 'zod';
import { composeEnvSchema } from './compose-env.ts';
import { ENV_SCHEMA, envSchemaOf } from './env-schema.ts';

interface Property {
  description?: string;
  example?: string;
  default?: string | number | boolean;
  enum?: string[];
  secret?: boolean;
  generated?: boolean;
}

const COMPOSE_HEADER =
  '# Generated from tools/scripts/compose-env.ts by `pnpm env:example`. The values are those of local development;\n' +
  '# staging and production get theirs from Coolify (docs/infra.md). Never write a real secret here.\n\n';

/** Variables with an example are set; the others are optional and shown commented out. */
export function renderEnvExample(
  schema: z.ZodType,
  header = '# Generated from src/env.ts by `pnpm env:example`. Copy to .env and adjust; never commit .env.\n\n',
): string {
  const json = z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' });
  const properties = Object.entries((json.properties ?? {}) as Record<string, Property>);
  const blocks = properties.map(
    ([name, { description, example, default: fallback, enum: values, secret, generated }]) => {
      if (!description) throw new Error(`${name} needs a description in its schema`);
      const required = json.required?.includes(name) ?? false;
      if (required && example === undefined) throw new Error(`${name} is required: add an example`);
      const details = [
        required ? 'Required.' : fallback === undefined ? 'Optional.' : `Default: ${fallback}.`,
        ...(values ? [`One of: ${values.join(', ')}.`] : []),
        ...(secret ? ['Secret.'] : []),
        ...(generated ? ['Written by `pnpm compose:env`.'] : []),
      ];
      const line = example === undefined ? `# ${name}=${fallback ?? ''}` : `${name}=${example}`;
      return `# ${description}\n# ${details.join(' ')}\n${line}\n`;
    },
  );
  return `${header}${blocks.join('\n')}`;
}

async function main(check: boolean): Promise<void> {
  const root = resolve(import.meta.dirname, '../..');
  const examples: { target: string; content: string }[] = [
    {
      target: join(root, 'infra/compose/.env.example'),
      content: renderEnvExample(composeEnvSchema, COMPOSE_HEADER),
    },
    { target: join(root, ENV_SCHEMA), content: envSchemaOf(root, composeEnvSchema) },
  ];
  for (const app of readdirSync(join(root, 'apps'))) {
    const source = join(root, 'apps', app, 'src/env.ts');
    if (!existsSync(source)) continue;
    const module = (await import(pathToFileURL(source).href)) as { envSchema: z.ZodType };
    examples.push({
      target: join(root, 'apps', app, '.env.example'),
      content: renderEnvExample(module.envSchema),
    });
  }
  for (const { target, content } of examples) {
    const current = existsSync(target) ? readFileSync(target, 'utf8') : '';
    if (current === content) continue;
    const name = relative(root, target);
    if (check) {
      console.error(`${name} is out of date. Run \`pnpm env:example\`.`);
      process.exitCode = 1;
    } else {
      writeFileSync(target, content);
      console.log(`Wrote ${name}`);
    }
  }
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main(process.argv.includes('--check'));
}
