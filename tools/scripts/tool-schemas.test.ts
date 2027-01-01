// SPDX-License-Identifier: AGPL-3.0-only
import { readFileSync } from 'node:fs';
import { TOOL_SCHEMAS } from '@dawwen/agent-tools/schema';
import { exportTools } from '@dawwen/ai';
import { expect, test } from 'vitest';
import { renderToolSchemas } from './tool-schemas.js';

test('[F3.2] packages/ai/tool-schemas.json is the export of every tool (run `pnpm tool-schemas`)', () => {
  const file = new URL('../../packages/ai/tool-schemas.json', import.meta.url);
  expect(readFileSync(file, 'utf8')).toBe(renderToolSchemas(exportTools(TOOL_SCHEMAS.all)));
});
