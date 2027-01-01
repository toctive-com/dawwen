// SPDX-License-Identifier: AGPL-3.0-only
// The JSON Schema export of every agent tool (E3 F3.2 Behavior 7, T3.2-02): strict-compatible parameters from the zod
// input (`strictSchema`, 03-ai §5.3), wire names with `__` for `.`, and a lint of the description the model reads.
// Only the export: which tools form the native core array, their tokens and the ≤ 4k lint are T3.2-90.
import { type ToolSchema, HANDLE, HANDLE_KINDS, handlePatternOf } from '@dawwen/agent-tools/schema';
import { countUnions, strictSchema } from '../client/schema.js';

type Json = Record<string, unknown>;

/** What OpenAI, Anthropic and Gemini accept as a function name. */
export const WIRE_NAME = /^[a-zA-Z0-9_-]{1,64}$/;

/** `items.bulk_update` → `items__bulk_update`. A canonical name never holds `__`, so the mapping is one to one. */
export const toWireName = (name: string): string => name.replaceAll('.', '__');

/** `items__bulk_update` → `items.bulk_update`: the name of a tool the model called. */
export const fromWireName = (wireName: string): string => wireName.replaceAll('__', '.');

/** One tool as the model is offered it. */
export interface ExportedTool {
  /** The canonical name (`items.complete`). */
  name: string;
  /** The name on the wire (`items__complete`). */
  wire_name: string;
  description: string;
  /** The strict JSON Schema of the arguments: no other fields, every field required. */
  parameters: Json;
  /** Fields with more than one type. Anthropic allows 16 in all strict tools of a request (T3.2-90 spends them). */
  unions: number;
}

/** What the export reads of a tool schema (or of a tool, which holds its schema). */
export type ExportableTool = Pick<ToolSchema, 'name' | 'description' | 'input'>;

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const ARABIC = /\p{Script=Arabic}/u;
const LATIN_WORD = /\b[A-Za-z]{2,}\b/g;
/** The Arabic example: `e.g. «…»`, with Arabic inside the quotes. */
const EXAMPLE = /\be\.g\.\s*«([^«»]*)»/g;
const MIN_ENGLISH_WORDS = 3;

/**
 * The problems of a description: it must be English, with at least one Arabic example of a request the tool serves as
 * `e.g. «…»`, and no UUID (Behavior 3a: no UUID in a tool definition).
 */
export function lintDescription(description: string): string[] {
  const problems: string[] = [];
  const examples = [...description.matchAll(EXAMPLE)].map(([, example]) => example ?? '');
  if (!examples.some((example) => ARABIC.test(example))) {
    problems.push('has no Arabic example written as e.g. «…»');
  }
  const english = description.replaceAll(/«[^«»]*»/g, ' ');
  if (ARABIC.test(english)) problems.push('has Arabic outside «…»; the instructions are English');
  if ((english.match(LATIN_WORD) ?? []).length < MIN_ENGLISH_WORDS) {
    problems.push(`has fewer than ${String(MIN_ENGLISH_WORDS)} English words`);
  }
  if (UUID.test(description)) problems.push('contains a UUID');
  return problems;
}

/** An argument that names an entity by its id: `id`, `ids`, `item_id`, `workspace_ids`… */
const ID_ARGUMENT = /(?:^|_)ids?$/;
const HANDLE_PATTERNS = new Set([
  HANDLE.source,
  ...(Object.keys(HANDLE_KINDS) as (keyof typeof HANDLE_KINDS)[]).map(
    (kind) => handlePatternOf(kind).source,
  ),
]);

/** The strings a value can be: itself, the members of `anyOf` and the items of an array. */
function stringsOf(node: Json): Json[] {
  if (Array.isArray(node.anyOf)) return (node.anyOf as Json[]).flatMap(stringsOf);
  if (node.type === 'array' && node.items) return stringsOf(node.items as Json);
  return node.type === 'null' ? [] : [node];
}

/**
 * The problems of the entity references of a schema (Behavior 3a): an argument named like an id is a handle
 * (`handleOf(kind)`), and nothing is typed as a UUID.
 */
export function checkIdArguments(node: Json, path = ''): string[] {
  const problems: string[] = [];
  if (node.format === 'uuid') problems.push(`${path || 'the root'}: is a UUID; use handleOf(kind)`);
  for (const [name, child] of Object.entries((node.properties ?? {}) as Record<string, Json>)) {
    const at = path ? `${path}.${name}` : name;
    if (ID_ARGUMENT.test(name)) {
      const loose = stringsOf(child).filter(
        (one) => one.type !== 'string' || !HANDLE_PATTERNS.has(String(one.pattern)),
      );
      if (loose.length > 0)
        problems.push(`${at}: names an entity but is not a handle; use handleOf(kind)`);
    }
    problems.push(...checkIdArguments(child, at));
  }
  if (node.items) problems.push(...checkIdArguments(node.items as Json, `${path}[]`));
  for (const member of (node.anyOf ?? []) as Json[])
    problems.push(...checkIdArguments(member, path));
  return problems;
}

/** Exports one tool. Throws with every problem it finds. */
export function exportTool(tool: ExportableTool): ExportedTool {
  const fail = (problems: readonly string[]): never => {
    throw new TypeError(problems.map((problem) => `Tool ${tool.name}: ${problem}`).join('\n'));
  };
  const wireName = toWireName(tool.name);
  const problems: string[] = [];
  if (!WIRE_NAME.test(wireName)) problems.push(`the wire name ${wireName} is not a function name`);
  if (fromWireName(wireName) !== tool.name)
    problems.push(`the wire name ${wireName} does not map back`);
  problems.push(
    ...lintDescription(tool.description).map((problem) => `the description ${problem}`),
  );
  let parameters: Json = {};
  try {
    parameters = strictSchema(tool.input) as Json;
  } catch (error) {
    problems.push(`the input is not strict-compatible: ${(error as Error).message}`);
  }
  problems.push(...checkIdArguments(parameters));
  if (UUID.test(JSON.stringify(parameters))) problems.push('the parameters contain a UUID');
  if (problems.length > 0) fail(problems);
  return Object.freeze({
    name: tool.name,
    wire_name: wireName,
    description: tool.description,
    parameters,
    unions: countUnions(parameters),
  });
}

/**
 * Exports every tool, sorted by name. Throws with the problems of all of them, and when two share a wire name, so CI
 * names every tool that does not export or lint at once.
 */
export function exportTools(tools: readonly ExportableTool[]): readonly ExportedTool[] {
  const problems: string[] = [];
  const exported: ExportedTool[] = [];
  const byWireName = new Map<string, string>();
  for (const tool of tools) {
    try {
      exported.push(exportTool(tool));
    } catch (error) {
      problems.push((error as Error).message);
    }
    const wireName = toWireName(tool.name);
    const other = byWireName.get(wireName);
    if (other !== undefined) {
      problems.push(`Tools ${other} and ${tool.name} share the wire name ${wireName}`);
    }
    byWireName.set(wireName, tool.name);
  }
  if (problems.length > 0) throw new TypeError(problems.join('\n'));
  return Object.freeze(exported.sort((a, b) => (a.name < b.name ? -1 : 1)));
}

/** The tool of a wire name the model called, or undefined for a name it made up. */
export function toolOfWireName<T extends { name: string }>(
  tools: readonly T[],
  wireName: string,
): T | undefined {
  const name = fromWireName(wireName);
  return toWireName(name) === wireName ? tools.find((tool) => tool.name === name) : undefined;
}
