// SPDX-License-Identifier: AGPL-3.0-only
// The tools of the agent, for the executor and the runner. The canonical catalog of E3 F3.2 Behavior 2 names them; each
// owner task adds its tool here and its schema to `TOOL_SCHEMAS` in the same change.
import { type AnyCommand, COMMANDS } from '@dawwen/core';
import type { AnyTool } from './define.js';
import { PEOPLE_TOOLS } from './people.js';
import { type Catalog, catalogOf } from './schema/index.js';
import { WORKSPACE_TOOLS } from './workspaces.js';

/**
 * A lookup of tools by name. Throws when two share a name, or when a tool runs a command that is not in `commands`: a
 * tool wraps the product's command, never a copy of it, so the agent and the screens share one path (AGENTS.md).
 */
export function toolRegistry(
  tools: readonly AnyTool[],
  commands: readonly AnyCommand[] = COMMANDS,
): Catalog<AnyTool> {
  for (const tool of tools) {
    if (tool.kind === 'command' && !commands.includes(tool.command)) {
      throw new TypeError(
        `Tool ${tool.name} runs ${tool.command.name}, which is not a registered command`,
      );
    }
  }
  return catalogOf(tools);
}

/** Every tool; a test keeps it equal to `TOOL_SCHEMAS`. */
export const TOOLS: Catalog<AnyTool> = toolRegistry([...PEOPLE_TOOLS, ...WORKSPACE_TOOLS]);
