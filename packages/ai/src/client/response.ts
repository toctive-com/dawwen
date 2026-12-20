// SPDX-License-Identifier: AGPL-3.0-only
// Reads the answers of OpenRouter, whole or as a stream, into one form.
import { z } from 'zod';
import { AiError, apiErrorSchema, fromApi } from './errors.js';
import { readEvents } from './sse.js';
import type { ToolCallPart } from './request.js';

const usageSchema = z.object({
  prompt_tokens: z.number(),
  completion_tokens: z.number(),
  cost: z.number().nullish(),
  prompt_tokens_details: z
    .object({ cached_tokens: z.number().nullish(), cache_write_tokens: z.number().nullish() })
    .nullish(),
  completion_tokens_details: z.object({ reasoning_tokens: z.number().nullish() }).nullish(),
});
export type ApiUsage = z.infer<typeof usageSchema>;

const toolCallSchema = z.object({
  index: z.number().optional(),
  id: z.string().nullish(),
  function: z.object({ name: z.string().nullish(), arguments: z.string().nullish() }).optional(),
});
const contentSchema = z.object({
  content: z.string().nullish(),
  refusal: z.string().nullish(),
  tool_calls: z.array(toolCallSchema).nullish(),
  reasoning_details: z.array(z.unknown()).nullish(),
});
/** A whole answer has `message`, a piece of a stream has `delta`. */
const chunkSchema = z.object({
  id: z.string().nullish(),
  model: z.string().nullish(),
  provider: z.string().nullish(),
  error: apiErrorSchema.nullish(),
  choices: z
    .array(
      z.object({
        finish_reason: z.string().nullish(),
        message: contentSchema.nullish(),
        delta: contentSchema.nullish(),
        error: apiErrorSchema.nullish(),
      }),
    )
    .nullish(),
  usage: usageSchema.nullish().catch(null),
});

/** What is known of an answer. It is filled while it arrives, so a call that breaks off still has its first half. */
export interface Answer {
  generationId: string | null;
  /** OpenRouter sent an error instead of an answer, so it has tried every model of the request. */
  rejected: boolean;
  model: string | null;
  provider: string | null;
  text: string;
  refused: boolean;
  toolCalls: ToolCallPart[];
  reasoningDetails: unknown[];
  finishReason: string | null;
  usage: ApiUsage | null;
}

export const emptyAnswer = (): Answer => ({
  generationId: null,
  rejected: false,
  model: null,
  provider: null,
  text: '',
  refused: false,
  toolCalls: [],
  reasoningDetails: [],
  finishReason: null,
  usage: null,
});

export interface ReadOptions {
  onText?: ((text: string) => void) | undefined;
  /** Called for every piece, not for comments. */
  onProgress?: (() => void) | undefined;
}

/** Reads the answer into `answer`. Throws an AiError for an error inside it. */
export async function readAnswer(
  response: Response,
  answer: Answer,
  { onText, onProgress }: ReadOptions = {},
): Promise<void> {
  answer.generationId = response.headers.get('x-generation-id');
  if (!response.ok) {
    answer.rejected = true;
    const body = z.object({ error: apiErrorSchema }).safeParse(tryJson(await response.text()));
    throw fromApi(body.data?.error, response.status, response.headers.get('retry-after'));
  }
  if (!onText) {
    add(answer, await response.text());
  } else if (response.body) {
    for await (const event of readEvents(response.body)) {
      onProgress?.();
      const text = add(answer, event);
      if (text) onText(text);
    }
  }
  // Without holes, if a provider skips a number.
  answer.toolCalls = Object.values(answer.toolCalls);
  if (answer.finishReason === null) {
    throw new AiError('E_AI_UNAVAILABLE', 'the answer stopped before its end');
  }
}

function add(answer: Answer, json: string): string {
  const { data: chunk } = chunkSchema.safeParse(tryJson(json));
  if (!chunk) throw new AiError('E_AI_UNAVAILABLE', 'the answer is not in the known form');
  answer.generationId ??= chunk.id ?? null;
  answer.model = chunk.model ?? answer.model;
  answer.provider = chunk.provider ?? answer.provider;
  answer.usage = chunk.usage ?? answer.usage;

  const choice = chunk.choices?.[0];
  const error = chunk.error ?? choice?.error;
  if (error) throw fromApi(error, Number(error.code) || 502);
  answer.finishReason = choice?.finish_reason ?? answer.finishReason;
  if (answer.finishReason === 'error') throw fromApi(undefined, 502);

  const piece = choice?.message ?? choice?.delta;
  answer.text += piece?.content ?? '';
  answer.refused ||= Boolean(piece?.refusal);
  for (const detail of piece?.reasoning_details ?? []) addDetail(answer.reasoningDetails, detail);
  for (const [place, call] of (piece?.tool_calls ?? []).entries()) {
    const known = (answer.toolCalls[call.index ?? place] ??= {
      id: '',
      type: 'function',
      function: { name: '', arguments: '' },
    });
    known.id ||= call.id ?? '';
    known.function.name ||= call.function?.name ?? '';
    known.function.arguments += call.function?.arguments ?? '';
  }
  return piece?.content ?? '';
}

const detailSchema = z.looseObject({
  type: z.enum(['reasoning.text', 'reasoning.summary']),
  index: z.number().nullish(),
});

/** A stream cuts one thought into pieces, and its signature comes last. The model wants them back as one. */
function addDetail(details: unknown[], piece: unknown): void {
  const { data: next } = detailSchema.safeParse(piece);
  const { data: last } = detailSchema.safeParse(details.at(-1));
  if (!next || !last || next.type !== last.type || next.index !== last.index) {
    details.push(piece);
    return;
  }
  const joined: Record<string, unknown> = { ...last };
  for (const [name, value] of Object.entries(next)) {
    const before = joined[name];
    const isText = (name === 'text' || name === 'summary') && typeof value === 'string';
    if (isText && typeof before === 'string') joined[name] = before + value;
    else if (value !== null) joined[name] = value;
  }
  details[details.length - 1] = joined;
}

/** Undefined for text that is not JSON. The error of JSON.parse would quote it. */
export function tryJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
