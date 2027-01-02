// SPDX-License-Identifier: AGPL-3.0-only
// The sensitivity check of a fact the owner asks Dawwen to remember (E3 F3.6 Behavior 4a, T3.6-13): the lexicon of core
// (layer 1) and the small `facts.sensitivity` call (layer 2, 03-ai §1.2), combined stricter-of by `combineSensitivity`.
// For the owner-instruction path (`people.remember`, T3.6-03) and facts typed on the person page (`memory.edit`). The
// model gets the fact text only: the person's names become «فلان» and contact details are cut out (no person names or
// contact data in its input). A tainted source goes to providers that keep nothing (D-027). Fail closed: a timeout, a
// refusal, an answer outside the schema, no model to ask or any other error is a `failed` layer 2, and so sensitive.
import {
  combineSensitivity,
  findUnsafeSpans,
  type Layer2Failure,
  type Layer2Result,
  type SensitivityVerdict,
} from '@dawwen/core';
import {
  type AiClient,
  AiError,
  type AiErrorCode,
  factSensitivitySchema,
  loadPrompt,
  type Message,
  type Prompt,
  renderPrompt,
  type ResolvedTask,
} from '@dawwen/ai';
import { delimit, type DelimitOptions } from './delimit.js';

export const FACT_SENSITIVITY_PROMPT_VERSION = '1';
/**
 * The owner waits (an agent turn, the person page), and a late answer changes nothing that failing closed does not:
 * after this the fact counts as sensitive. Shorter than the L0 timeout of the task, so one slow model is enough.
 */
export const FACT_SENSITIVITY_TIMEOUT_MS = 5000;
/** What the person is called in the text the model sees. */
export const PERSON_PLACEHOLDER = 'فلان';
const CONTACT_PLACEHOLDER = '…';

let cached: Prompt | undefined;
const prompt = () => (cached ??= loadPrompt('facts.sensitivity', FACT_SENSITIVITY_PROMPT_VERSION));

export interface FactSensitivityInput {
  /** The fact as the owner said or typed it. */
  text: string;
  /** The names and aliases of the person the fact is about: they never reach the model. */
  names: readonly string[];
  /** The turn or the source text carries someone else's content (D-027): the call goes only to ZDR providers. */
  tainted: boolean;
}

export interface FactSensitivityRequest {
  messages: Message[];
  thirdParty: boolean;
  promptVersion: string;
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The fact as the model may see it: each name of the person (as a whole word, also with the letters Arabic joins to
 * its front, «و», «ف», «ب», «ل», «ك», «ال», in any case) is «فلان», and phone numbers, emails, links and account numbers are cut out.
 */
export function redactFact(text: string, names: readonly string[]): string {
  let redacted = text;
  const spans = findUnsafeSpans(redacted);
  for (const { start, end } of [...spans].reverse()) {
    redacted = `${redacted.slice(0, start)}${CONTACT_PLACEHOLDER}${redacted.slice(end)}`;
  }
  // Longest first, so «حسن علي» goes before «حسن».
  const sorted = [
    ...new Set(names.map((name) => name.trim()).filter((name) => name.length >= 2)),
  ].sort((a, b) => b.length - a.length);
  for (const name of sorted) {
    const pattern = new RegExp(
      `(?<![\\p{L}\\p{N}])([وف]?[بلك]?(?:ال)?)${escape(name)}(?![\\p{L}\\p{N}])`,
      'giu',
    );
    redacted = redacted.replace(
      pattern,
      (_match, prefix: string) => `${prefix}${PERSON_PLACEHOLDER}`,
    );
  }
  return redacted;
}

export function renderFactSensitivityRequest(
  input: FactSensitivityInput,
  options: DelimitOptions = {},
): FactSensitivityRequest {
  const provenance = input.tainted ? 'mixed' : 'self';
  return {
    messages: [
      { role: 'system', content: renderPrompt(prompt(), {}) },
      {
        role: 'user',
        content: delimit(redactFact(input.text, input.names), 'fact', provenance, options),
      },
    ],
    thirdParty: input.tainted,
    promptVersion: FACT_SENSITIVITY_PROMPT_VERSION,
  };
}

export interface FactSensitivityDeps {
  client: AiClient;
  /**
   * `facts.sensitivity` resolved for the tenant and budget. `null` when no model may be asked (the task is off, or the
   * budget route is `greedy`): the check is then the lexicon plus a failed layer 2, so sensitive.
   */
  task: ResolvedTask | null;
  tenantId: string;
  userId?: string | undefined;
  /** The caller's own cancellation: it is passed on, not read as an answer. */
  signal?: AbortSignal | undefined;
  timeoutMs?: number;
  /** Told about every failure of layer 2, for the logs; the verdict already counts it as sensitive. */
  onFailure?: (error: unknown) => void;
  delimit?: DelimitOptions;
}

export type FactSensitivityCheck = SensitivityVerdict & { layer2: Layer2Result };

/** The failures of layer 2 that have their own reason; any other error is `unavailable`. */
const FAILURE_OF: Partial<Record<AiErrorCode, Layer2Failure>> = {
  E_AI_TIMEOUT: 'timeout',
  E_AI_REFUSED: 'refused',
  E_AI_BAD_ANSWER: 'bad_answer',
  E_AI_CUT_OFF: 'bad_answer',
};

function failureOf(error: unknown, timedOut: boolean): Layer2Result {
  if (timedOut) return { status: 'failed', reason: 'timeout' };
  const reason = error instanceof AiError ? FAILURE_OF[error.code] : undefined;
  return { status: 'failed', reason: reason ?? 'unavailable' };
}

/** Asks layer 2. Never throws for the model's sake: only the caller's own cancellation ends it without an answer. */
export async function askFactSensitivity(
  deps: FactSensitivityDeps,
  input: FactSensitivityInput,
): Promise<Layer2Result> {
  const { task } = deps;
  if (task === null || !task.enabled) return { status: 'failed', reason: 'no_chain' };
  const request = renderFactSensitivityRequest(input, deps.delimit);
  const timer = AbortSignal.timeout(deps.timeoutMs ?? FACT_SENSITIVITY_TIMEOUT_MS);
  try {
    const answer = await deps.client.chat({
      task,
      tenantId: deps.tenantId,
      userId: deps.userId,
      messages: request.messages,
      thirdParty: request.thirdParty,
      output: { name: 'fact_sensitivity', schema: factSensitivitySchema },
      signal: deps.signal ? AbortSignal.any([timer, deps.signal]) : timer,
    });
    const { sensitivity, categories } = answer.output;
    return { status: 'answered', sensitivity, categories };
  } catch (error) {
    if (deps.signal?.aborted) throw error;
    deps.onFailure?.(error);
    return failureOf(error, timer.aborted);
  }
}

/** The whole check of Behavior 4a for one fact: layer 1 on the text as written, layer 2 on the redacted text. */
export async function checkFactSensitivity(
  deps: FactSensitivityDeps,
  input: FactSensitivityInput,
): Promise<FactSensitivityCheck> {
  const layer2 = await askFactSensitivity(deps, input);
  return { ...combineSensitivity(input.text, layer2), layer2 };
}
