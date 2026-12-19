// SPDX-License-Identifier: AGPL-3.0-only
// Generates apps/*/.env.example from each app's env schema. With --check it fails on drift instead.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { z } from 'zod';

interface Property {
  description?: string;
  example?: string;
  default?: string | number | boolean;
  enum?: string[];
}

/** Variables with an example are set; the others are optional and shown commented out. */
export function renderEnvExample(schema: z.ZodType): string {
  const json = z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' });
  const properties = Object.entries((json.properties ?? {}) as Record<string, Property>);
  const blocks = properties.map(
    ([name, { description, example, default: fallback, enum: values }]) => {
      if (!description) throw new Error(`${name} needs a description in its schema`);
      const required = json.required?.includes(name) ?? false;
      if (required && example === undefined) throw new Error(`${name} is required: add an example`);
      const details = [
        required ? 'Required.' : fallback === undefined ? 'Optional.' : `Default: ${fallback}.`,
        ...(values ? [`One of: ${values.join(', ')}.`] : []),
      ];
      const line = example === undefined ? `# ${name}=${fallback ?? ''}` : `${name}=${example}`;
      return `# ${description}\n# ${details.join(' ')}\n${line}\n`;
    },
  );
  return `# Generated from src/env.ts by \`pnpm env:example\`. Copy to .env and adjust; never commit .env.\n\n${blocks.join('\n')}`;
}

async function main(check: boolean): Promise<void> {
  const apps = resolve(import.meta.dirname, '../../apps');
  for (const app of readdirSync(apps)) {
    const source = join(apps, app, 'src/env.ts');
    if (!existsSync(source)) continue;
    const module = (await import(pathToFileURL(source).href)) as { envSchema: z.ZodType };
    const expected = renderEnvExample(module.envSchema);
    const target = join(apps, app, '.env.example');
    const current = existsSync(target) ? readFileSync(target, 'utf8') : '';
    if (current === expected) continue;
    if (check) {
      console.error(`apps/${app}/.env.example is out of date. Run \`pnpm env:example\`.`);
      process.exitCode = 1;
    } else {
      writeFileSync(target, expected);
      console.log(`Wrote apps/${app}/.env.example`);
    }
  }
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main(process.argv.includes('--check'));
}
