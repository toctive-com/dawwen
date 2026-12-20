// SPDX-License-Identifier: AGPL-3.0-only
// Builds the body of a request to OpenRouter (03-ai §1.5).
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { TASKS } from '../registry/defaults.js';
import type { ResolvedTask } from '../registry/resolve.js';
import type { Catalog, CatalogModel, Params, Reasoning, TaskDef } from '../registry/types.js';

interface CacheControl {
  /** Where a part that stays the same ends. Only Anthropic's models need it. */
  cache_control?: { type: 'ephemeral'; ttl?: '1h' };
}
export type Part =
  | ({ type: 'text'; text: string } & CacheControl)
  | { type: 'input_audio'; input_audio: { data: string; format: string } }
  | ({ type: 'image_url'; image_url: { url: string } } & CacheControl);

export interface ToolCallPart {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}
export interface AssistantMessage {
  role: 'assistant';
  content: string | null;
  tool_calls?: ToolCallPart[];
  /** The thinking of the model. Send it back unchanged in a conversation with tools. */
  reasoning_details?: unknown[];
}
export type Message =
  | { role: 'system' | 'user'; content: string | Part[] }
  | AssistantMessage
  | { role: 'tool'; tool_call_id: string; content: string | Part[] };

export interface Tool extends CacheControl {
  type: 'function';
  function: { name: string; description: string; parameters: object; strict?: boolean };
}

export interface BodyOptions {
  task: ResolvedTask;
  params: Params;
  leg: Leg;
  messages: readonly Message[];
  tools?: readonly Tool[] | undefined;
  output?: { name: string; schema: object } | undefined;
  stream: boolean;
  zdr: boolean;
  sessionId: string;
}

const SORT = { L0: 'latency', L1: undefined, L2: 'price', L3: 'price' } as const;

export function requestBody(options: BodyOptions) {
  const { task, params, leg, messages, tools, output, stream, zdr, sessionId } = options;
  const { latency }: TaskDef = TASKS[task.key];
  const { order, sort = order ? undefined : SORT[latency], ...routing } = task.routing;
  // Rounded up, so that a price exactly at the limit still fits.
  const perMillion = (tokens: number) => String(Math.ceil((task.maxCostUsd / tokens) * 1e10) / 1e4);
  return {
    models: leg.models,
    messages,
    max_tokens: params.max_tokens ?? task.maxOutputTokens,
    ...(leg.temperature !== undefined && { temperature: leg.temperature }),
    ...(leg.reasoning && { reasoning: leg.reasoning }),
    ...(tools?.length && { tools }),
    ...(output && {
      response_format: { type: 'json_schema', json_schema: { ...output, strict: true } },
      // Repairs small mistakes in the JSON. It does not work on a stream.
      ...(!stream && { plugins: [{ id: 'response-healing' }] }),
    }),
    ...(stream && { stream }),
    session_id: sessionId,
    provider: {
      ...routing,
      ...(order && { order }),
      ...(sort && { sort }),
      // Never a provider that stores or trains on what we send (D-027).
      data_collection: 'deny',
      ...(zdr && { zdr }),
      ...((output ?? tools?.length) ? { require_parameters: true } : {}),
      // A provider whose price for the input or the output alone is over the limit of the call.
      max_price: {
        prompt: perMillion(task.maxInputTokens),
        completion: perMillion(task.maxOutputTokens),
      },
    },
  };
}

/** Keeps calls that begin the same at one provider, where they are cached. OpenRouter does not learn our ids. */
export const sessionId = (tenantId: string, session: string) =>
  createHash('sha256').update(`${tenantId}:${session}`).digest('hex').slice(0, 32);

/** Models that are asked in one request: OpenRouter tries them in this order. */
export interface Leg {
  models: string[];
  reasoning?: { effort: string } | { enabled: true } | undefined;
  temperature?: number | undefined;
}

/**
 * One request has one level of reasoning and one temperature, but not every model accepts the same: some cannot stop
 * thinking. So only neighbours that get the same settings share a request.
 */
export function legsOf(models: readonly string[], params: Params, catalog: Catalog): Leg[] {
  const legs: (Leg & { key: string })[] = [];
  for (const id of models) {
    const model = catalog.get(id);
    const settings = {
      reasoning: reasoningFor(model, params.reasoning),
      temperature: model?.capabilities.includes('temperature') ? params.temperature : undefined,
    };
    const key = JSON.stringify(settings);
    const last = legs.at(-1);
    if (last?.key === key) last.models.push(id);
    else legs.push({ models: [id], key, ...settings });
  }
  return legs.map(({ models, reasoning, temperature }) => ({ models, reasoning, temperature }));
}

const EFFORTS = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'];

/** The wanted level, or else the next higher one that the model has, or else its highest. */
function reasoningFor(model: CatalogModel | undefined, wanted: Reasoning): Leg['reasoning'] {
  const reasoning = model?.reasoning;
  // Asking for it would leave out every provider of a model that does not reason.
  if (!reasoning) return undefined;
  if (wanted === 'off' && !reasoning.mandatory) return { effort: 'none' };
  const levels = EFFORTS.filter((level) => reasoning.efforts?.includes(level) ?? true);
  if (levels.length === 0) return reasoning.mandatory ? undefined : { enabled: true };
  const least = wanted === 'off' ? 0 : EFFORTS.indexOf(wanted);
  const effort = levels.find((level) => EFFORTS.indexOf(level) >= least) ?? levels.at(-1);
  return effort === undefined ? undefined : { effort };
}

/**
 * The JSON Schema of an answer, for the strict mode of the providers: no other fields, and every field required. Use
 * `nullable()` for a value that can be missing (03-ai §5.3).
 */
export function strictSchema(schema: z.ZodType): object {
  const { $schema: _, ...json } = z.toJSONSchema(schema, { io: 'input' });
  closeObjects(json);
  return json;
}

function closeObjects(node: unknown): void {
  if (node === null || typeof node !== 'object') return;
  const { type, properties, required = [] } = node as Record<string, unknown>;
  if (type === 'object' && properties !== null && typeof properties === 'object') {
    const optional = Object.keys(properties).filter(
      (name) => !(required as string[]).includes(name),
    );
    if (optional.length > 0) {
      throw new Error(`Use nullable() instead of optional() for: ${optional.join(', ')}`);
    }
    Object.assign(node, { additionalProperties: false });
  }
  for (const child of Object.values(node)) closeObjects(child);
}
