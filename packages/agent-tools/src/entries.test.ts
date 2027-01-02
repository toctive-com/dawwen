// SPDX-License-Identifier: AGPL-3.0-only
// The client-safe entry `@dawwen/agent-tools/schema` (02-architecture §1 rule 4) reaches only itself, core and zod.
// ESLint and dependency-cruiser enforce it for the whole workspace; this test names the files.
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import * as schemaEntry from './schema/index.js';
import * as serverEntry from './index.js';

const SCHEMA = new URL('./schema/', import.meta.url);
const shipped = readdirSync(SCHEMA).filter(
  (file) => file.endsWith('.ts') && !file.includes('.test.'),
);
const imports = (file: string) =>
  [...readFileSync(new URL(file, SCHEMA), 'utf8').matchAll(/\bfrom\s+'([^']+)'/g)].map(
    ([, specifier]) => specifier ?? '',
  );

describe('[F3.2] client and server entries', () => {
  test.each(shipped)('schema/%s imports only the schema entry, core and zod', (file) => {
    const outside = imports(file).filter(
      (specifier) =>
        !(specifier.startsWith('./') && !specifier.includes('..')) &&
        specifier !== 'zod' &&
        specifier !== '@dawwen/core',
    );
    expect(outside).toEqual([]);
  });

  test('the schema entry exports names, inputs, risks, previews and the T4 list, and nothing that runs', () => {
    expect(Object.keys(schemaEntry).sort()).toEqual([
      'BULK_THRESHOLD',
      'HANDLE',
      'HANDLE_KINDS',
      'MIXED_GROUP_WRITERS',
      'RISKS',
      'T4_COMMANDS',
      'T4_SETTINGS_COLUMNS',
      'T4_SETTINGS_FIELDS',
      'T4_TABLES',
      'TIER_OF_RISK',
      'TOOL_SCHEMAS',
      'TOOL_SCOPES',
      'bulkAbove',
      'catalogOf',
      'defineToolSchema',
      'handleOf',
      'handlePatternOf',
      'isRisk',
      'maxRisk',
      'riskOf',
      't4ReasonOf',
      't4ToolsIn',
    ]);
  });

  test('the server entry holds defineTool, the registry, the executor and the confirmations', () => {
    expect(Object.keys(serverEntry).sort()).toEqual([
      'AGENT_WRITE_LIMITS',
      'ESCALATIONS',
      'MODEL_ERROR_CODES',
      'TOOLS',
      'argsHashOf',
      'confirmToolCall',
      'defineTool',
      'entityRefsOf',
      'executeToolCall',
      'executeToolCallIn',
      'idempotencyKeyOf',
      'modelResultOf',
      'recordToolCallOutcome',
      'snapshotOf',
      'toolCallIdOf',
      'toolCallRowOf',
      'toolRegistry',
    ]);
  });
});
