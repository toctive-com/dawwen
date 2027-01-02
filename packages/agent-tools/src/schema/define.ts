// SPDX-License-Identifier: AGPL-3.0-only
// The client-safe half of a tool (E3 F3.2 Behavior 1): its name, zod input, risk and preview. Screens render
// confirmations and previews from it; the server half (`defineTool` of the package root) adds what the tool runs.
import type { z } from 'zod';
import { isRisk, maxRisk, type Risk } from './risk.js';

/** What a tool acts on: one workspace (the conversation's, by default) or the whole tenant. */
export const TOOL_SCOPES = Object.freeze(['workspace', 'tenant'] as const);
export type ToolScope = (typeof TOOL_SCOPES)[number];

/** The languages of a preview. The same as `LOCALES` of `@dawwen/i18n`, which this entry may not import (rule 4). */
export type PreviewLocale = 'ar' | 'en';

/** What `describe` gets: the language and a translator of `@dawwen/i18n` messages, given by the caller. */
export interface PreviewContext {
  locale: PreviewLocale;
  t: (key: string, values?: Readonly<Record<string, unknown>>) => string;
}

/** What `risk` can know, on the server and on a device alike. */
export interface RiskContext {
  /** The workspace of the conversation, or null when it spans the tenant. */
  workspaceId: string | null;
}

/** A feature of the plan (`F4.4`): the "Owner feature" of the canonical catalog. */
export type FeatureId = `F${number}.${number}`;

/** A milestone of the plan (`M2`): the "M" of the canonical catalog. */
export type MilestoneId = `M${number}`;

/** A tool's input: a strict zod object, so a model cannot slip in a field the tool does not read. */
export type ToolInput = z.ZodObject;

export interface ToolSchema<Name extends string = string, Input extends ToolInput = ToolInput> {
  /**
   * `family.action` in lower snake case (`items.bulk_update`), or one word (`search`). The canonical catalog of E3 F3.2
   * is the only place names are chosen. Wire names replace `.` with `__`, so a name never holds `__`.
   */
  name: Name;
  /**
   * What the model reads about the tool: concise English, then at least one Arabic example of a request it serves, as
   * `e.g. «…»` (F3.2 Behavior 7). The export lints it (`lintDescription` of `@dawwen/ai`).
   */
  description: string;
  input: Input;
  /** The default level: the "Risk" of the canonical catalog. */
  tier: Risk;
  /**
   * The level for these arguments (more than `BULK_THRESHOLD` items, another workspace…). It may only escalate:
   * `riskOf` never returns less than `tier`, whatever this returns.
   */
  risk?: (input: z.output<Input>, context: RiskContext) => Risk;
  /** The ar/en preview of the call, for the confirmation card and the activity log. */
  describe: (input: z.output<Input>, context: PreviewContext) => string;
  scope: ToolScope;
  /**
   * The feature that owns the tool: the first feature of the catalog row's "Owner feature". Every tool of
   * `TOOL_SCHEMAS` has one, checked against the catalog by `pnpm tool-catalog --check`; a test-only schema may leave
   * it out.
   */
  owner?: FeatureId;
  /** The milestone of the catalog row ("M"). Given with `owner`. */
  milestone?: MilestoneId;
}

/** A tool schema of any input, for lists. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- inputs differ per tool
export type AnyToolSchema = ToolSchema<string, any>;

const FEATURE = /^F[0-9]+\.[0-9]+$/;
const MILESTONE = /^M[0-9]+$/;
const NAME = /^[a-z]+(?:_[a-z]+)*(?:\.[a-z]+(?:_[a-z]+)*)?$/;

/** True for a zod object that refuses unknown keys (`z.strictObject`). */
function isStrictObject(input: unknown): boolean {
  const def = (input as { def?: { type?: string; catchall?: { def?: { type?: string } } } } | null)
    ?.def;
  return def?.type === 'object' && def.catchall?.def?.type === 'never';
}

/** Defines the client-safe half of a tool. Throws for a definition the executor could not trust. */
export function defineToolSchema<const Name extends string, Input extends ToolInput>(
  schema: ToolSchema<Name, Input>,
): Readonly<ToolSchema<Name, Input>> {
  const fail = (problem: string): never => {
    throw new TypeError(`Tool ${schema.name}: ${problem}`);
  };
  if (!NAME.test(schema.name)) fail('the name is not of the form family.action in snake case');
  if (typeof schema.description !== 'string' || schema.description.trim() === '')
    fail('the description is missing');
  if (!isStrictObject(schema.input)) fail('the input is not a strict zod object');
  if (!isRisk(schema.tier)) fail(`the tier ${String(schema.tier)} is not a risk level`);
  if (!(TOOL_SCOPES as readonly string[]).includes(schema.scope)) fail('the scope is unknown');
  if (typeof schema.describe !== 'function') fail('describe is missing');
  if ((schema.owner === undefined) !== (schema.milestone === undefined))
    fail('give the owner feature and the milestone together');
  if (schema.owner !== undefined && !FEATURE.test(schema.owner))
    fail(`the owner ${schema.owner} is not a feature like F4.4`);
  if (schema.milestone !== undefined && !MILESTONE.test(schema.milestone))
    fail(`the milestone ${schema.milestone} is not like M2`);
  return Object.freeze({ ...schema });
}

/**
 * The level of one call: the tool's tier, escalated by its `risk` for these (validated) arguments. The executor adds
 * its own escalations (taint, locked fields) on top.
 */
export function riskOf<Schema extends AnyToolSchema>(
  schema: Pick<Schema, 'name' | 'tier' | 'risk'>,
  input: z.output<Schema['input']>,
  context: RiskContext,
): Risk {
  if (!schema.risk) return schema.tier;
  const risk: unknown = schema.risk(input, context);
  if (!isRisk(risk)) throw new TypeError(`Tool ${schema.name}: risk returned ${String(risk)}`);
  return maxRisk(schema.tier, risk);
}
