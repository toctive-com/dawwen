// SPDX-License-Identifier: AGPL-3.0-only
// JSON Schemas that the strict modes of OpenAI, Anthropic and Gemini all accept (03-ai §5.3). A chain mixes providers, so
// a schema uses only what they share. The rules are from their documentation, read on 2026-12-20, and were tried on the
// endpoints on 2026-12-25 (T2.3-90).
import { z } from 'zod';

type Json = Record<string, unknown>;

/** Our own limit, because answers with deeper nesting cost more and go wrong more often. OpenAI allows 10. */
const MAX_DEPTH = 5;
/** OpenAI. */
const MAX_ENUM_VALUES = 1000;
/** Anthropic: fields that can have more than one type, such as every `nullable()`, in the whole schema. */
export const MAX_UNIONS = 16;

const FORMATS = [
  'date-time',
  'time',
  'date',
  'duration',
  'email',
  'hostname',
  'ipv4',
  'ipv6',
  'uuid',
];
const ALLOWED = new Set(
  'type properties required additionalProperties items enum anyOf description title format pattern minItems'.split(
    ' ',
  ),
);

/** Limits that Anthropic rejects and Gemini partly ignores. The model reads them, and zod checks the answer. */
const LIMITS: Record<string, (value: unknown) => string> = {
  minLength: (n) => `length at least ${String(n)}`,
  maxLength: (n) => `length at most ${String(n)}`,
  minimum: (n) => `at least ${String(n)}`,
  maximum: (n) => `at most ${String(n)}`,
  exclusiveMinimum: (n) => `more than ${String(n)}`,
  exclusiveMaximum: (n) => `less than ${String(n)}`,
  multipleOf: (n) => `a multiple of ${String(n)}`,
  minItems: (n) => `length at least ${String(n)}`,
  maxItems: (n) => `length at most ${String(n)}`,
};

/**
 * The JSON Schema of an answer: no other fields, every field required, and limits as words. Use `nullable()` for a value
 * that can be missing. Throws when the schema needs something that a provider rejects.
 */
export function strictSchema(schema: z.ZodType): object {
  const { $schema: _, ...json } = z.toJSONSchema(schema, { io: 'input', reused: 'inline' });
  if (json.type !== 'object') throw new Error('The root must be an object');
  return convert(json, '', 1);
}

/** How many fields can have more than one type. */
export function countUnions(node: unknown): number {
  if (node === null || typeof node !== 'object') return 0;
  const { type, anyOf } = node as Json;
  const own = !Array.isArray(node) && (Array.isArray(type) || Array.isArray(anyOf)) ? 1 : 0;
  return Object.values(node).reduce<number>((sum, child) => sum + countUnions(child), own);
}

/** Whether the provider of the model accepts a schema with this many unions. */
export const acceptsUnions = (model: string, unions: number) =>
  unions <= MAX_UNIONS || !model.startsWith('anthropic/');

function convert(source: Json, path: string, depth: number): Json {
  const fail = (problem: string): never => {
    throw new Error(`${path || 'The root'}: ${problem}`);
  };
  const { oneOf, ...node } = source;
  // Anthropic has no `oneOf`, and Gemini treats it like `anyOf`.
  if (oneOf) node.anyOf = oneOf;

  const hints: string[] = [];
  for (const [keyword, words] of Object.entries(LIMITS)) {
    const value = node[keyword];
    if (value === undefined || (keyword === 'minItems' && Number(value) <= 1)) continue;
    // zod adds the limits of safe integers to every integer.
    if (Math.abs(Number(value)) !== Number.MAX_SAFE_INTEGER) hints.push(words(value));
    Reflect.deleteProperty(node, keyword);
  }
  // Only Anthropic documents `const` as a keyword of its own.
  if (node.const !== undefined) {
    node.enum = [node.const];
    delete node.const;
  }
  // OpenAI answers a `date-time` with an offset such as +03:00 (seen 2026-12-25, T2.3-90), which plain
  // `z.iso.datetime()` rejects. Its pattern then allows only `Z`.
  if (
    node.format === 'date-time' &&
    typeof node.pattern === 'string' &&
    !node.pattern.includes('[+-]')
  ) {
    fail('use z.iso.datetime({ offset: true }), because OpenAI answers with an offset');
  }
  if (typeof node.format === 'string') {
    // The pattern that zod adds to these formats is too complex for Anthropic.
    if (FORMATS.includes(node.format)) delete node.pattern;
    else {
      if (node.pattern === undefined) hints.push(`format: ${node.format}`);
      delete node.format;
    }
  }
  if (typeof node.pattern === 'string') {
    if (/\(\?<?[=!]|\\[bB1-9]/.test(node.pattern)) {
      fail('a pattern cannot look around, refer back or use \\b');
    }
    // Without references, a group that captures means the same, and it is the only kind that Anthropic documents.
    node.pattern = node.pattern.replaceAll('(?:', '(');
  }
  if (hints.length > 0) {
    const about = typeof node.description === 'string' ? `${node.description} ` : '';
    node.description = `${about}(${hints.join(', ')})`;
  }
  if (Array.isArray(node.enum) && node.enum.length > MAX_ENUM_VALUES) {
    fail(`more than ${String(MAX_ENUM_VALUES)} values`);
  }
  if ((node.$ref ?? node.$defs) !== undefined) fail('a schema cannot contain itself or have an id');
  if (node.propertyNames !== undefined) {
    fail('use an array of keys and values instead of a record');
  }
  if (node.prefixItems !== undefined) fail('use an object instead of a tuple');
  const unknown = Object.keys(node).filter((keyword) => !ALLOWED.has(keyword));
  if (unknown.length > 0) fail(`not every provider knows ${unknown.join(', ')}`);

  if ((node.type ?? node.enum ?? node.anyOf) === undefined) fail('has no type');

  if ((node.type === 'object' || node.type === 'array') && depth > MAX_DEPTH) {
    fail(`nested deeper than ${String(MAX_DEPTH)} levels`);
  }
  if (node.type === 'object') {
    const properties = (node.properties ?? {}) as Record<string, Json>;
    const required = (node.required ?? []) as string[];
    const optional = Object.keys(properties).filter((name) => !required.includes(name));
    if (optional.length > 0)
      fail(`use nullable() instead of optional() for ${optional.join(', ')}`);
    node.properties = Object.fromEntries(
      Object.entries(properties).map(([name, child]) => [
        name,
        convert(child, path ? `${path}.${name}` : name, depth + 1),
      ]),
    );
    node.required = required;
    node.additionalProperties = false;
  }
  if (node.items) node.items = convert(node.items as Json, `${path}[]`, depth + 1);
  if (node.anyOf) node.anyOf = (node.anyOf as Json[]).map((child) => convert(child, path, depth));
  return node;
}
