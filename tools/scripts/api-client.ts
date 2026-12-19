// SPDX-License-Identifier: AGPL-3.0-only
// Generates packages/api-client from the built API. With --check it fails on drift instead.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import openapiTS, { astToString } from 'openapi-typescript';

const HEADER = `// SPDX-License-Identifier: AGPL-3.0-only
// Generated from openapi.json by \`pnpm api-client\`. Do not edit.
`;

/** The TypeScript types of an OpenAPI document. */
export async function renderSchema(openapi: string): Promise<string> {
  return HEADER + astToString(await openapiTS(openapi, { alphabetize: true }));
}

/** Writes the files that differ, or only names them. */
export function update(files: Record<string, string>, check: boolean): string[] {
  const changed = Object.entries(files).filter(
    ([file, content]) => !existsSync(file) || readFileSync(file, 'utf8') !== content,
  );
  if (!check) for (const [file, content] of changed) writeFileSync(file, content);
  return changed.map(([file]) => file);
}

/** In its own process: the API needs the compiled code, with the metadata of its decorators. */
function openApiOfBuiltApi(root: string): string {
  const directory = mkdtempSync(join(tmpdir(), 'dawwen-openapi-'));
  try {
    const target = join(directory, 'openapi.json');
    execFileSync(process.execPath, [join(root, 'apps/api/dist/write-openapi.js'), target], {
      stdio: 'inherit',
    });
    return readFileSync(target, 'utf8');
  } finally {
    rmSync(directory, { recursive: true });
  }
}

async function main(check: boolean): Promise<void> {
  const root = resolve(import.meta.dirname, '../..');
  const client = join(root, 'packages/api-client');
  const openapi = openApiOfBuiltApi(root);
  const changed = update(
    {
      [join(client, 'openapi.json')]: openapi,
      [join(client, 'src/schema.gen.ts')]: await renderSchema(openapi),
    },
    check,
  );
  if (check && changed.length > 0) {
    console.error('packages/api-client does not match the API. Run `pnpm api-client`.');
    process.exitCode = 1;
  } else if (!check) console.log(`API client: ${changed.length} files changed.`);
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main(process.argv.includes('--check'));
}
