// SPDX-License-Identifier: AGPL-3.0-only
// Writes the JSON Schema export of every agent tool to packages/ai/tool-schemas.json (E3 F3.2 Behavior 7, T3.2-02), so a
// change of what the model is offered shows in review. Fails on any tool that does not export or lint.
//
// Usage: tool-schemas            writes the file
//        tool-schemas --check    fails when a tool does not export or the file is out of date
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TOOL_SCHEMAS } from '@dawwen/agent-tools/schema';
import { type ExportedTool, exportTools } from '@dawwen/ai';
import { update } from './api-client.js';

const FILE = 'packages/ai/tool-schemas.json';

export const renderToolSchemas = (tools: readonly ExportedTool[]) =>
  `${JSON.stringify(tools, null, 2)}\n`;

function main(argument: string | undefined): number {
  if (argument !== undefined && argument !== '--check') {
    console.error('Usage: tool-schemas [--check]');
    return 2;
  }
  let content: string;
  try {
    content = renderToolSchemas(exportTools(TOOL_SCHEMAS.all));
  } catch (error) {
    console.error((error as Error).message);
    return 1;
  }
  const check = argument === '--check';
  const changed = update({ [resolve(import.meta.dirname, '../..', FILE)]: content }, check);
  if (!check || changed.length === 0) return 0;
  console.error(`${FILE} does not match the tools. Run \`pnpm tool-schemas\`.`);
  return 1;
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv[2]);
}
