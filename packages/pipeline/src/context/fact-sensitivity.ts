// SPDX-License-Identifier: AGPL-3.0-only
// The sensitivity check of a fact the owner asks Dawwen to remember (E3 F3.6 Behavior 4a, T3.6-13): the lexicon of core
// (layer 1) and the small `facts.sensitivity` call (layer 2, 03-ai §1.2), combined stricter-of by `combineSensitivity`.
// For the owner-instruction path (`people.remember`, T3.6-03) and facts typed on the person page (`memory.edit`). The
// model gets the fact text only: the person's names become «فلان» and contact details are cut out (no person names or
// contact data in its input). A tainted source goes to providers that keep nothing (D-027). Fail closed: a timeout, a
// refusal, an answer outside the schema, no model to ask or any other error is a `failed` layer 2, and so sensitive.
import {
  type BudgetState,
  combineSensitivity,
  findUnsafeSpans,
  type Layer2Failure,
  type Layer2Result,
  removeSpans,
  type SensitivityVerdict,
} from '@dawwen/core';
import {
  type AiClient,
  AiError,
  budgetRoute,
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

/** Dropped by the fold: harakat, the superscript alef, tatweel, and format controls (zero-width, bidi, soft hyphen). */
const DROPPED = /[\u064B-\u065F\u0670\u0640\p{Cf}]/u;
/** The letter folds of `normalizeArabic` in core, one character at a time. */
const LETTERS: Readonly<Record<string, string>> = {
  أ: 'ا',
  إ: 'ا',
  آ: 'ا',
  ٱ: 'ا',
  ى: 'ي',
  ئ: 'ي',
  ة: 'ه',
  ؤ: 'و',
  ء: '',
};

interface Folded {
  text: string;
  /** For each character of `text`, the span of the original character it came from. */
  starts: number[];
  ends: number[];
}

/**
 * The fold of core's `normalizeArabic` (NFKC, lower case, no harakat or tatweel, أ/إ/آ → ا, ى → ي, ة → ه, …) with a
 * map back to the original offsets, like `canonicalizeForChecks`: «أحمد», «احمد», «حَسَن» and «حســن» meet their
 * plain spelling, and a hit is cut from the text as it was written.
 */
function foldWithMap(text: string): Folded {
  const folded: Folded = { text: '', starts: [], ends: [] };
  let at = 0;
  for (const char of text) {
    const start = at;
    at += char.length;
    if (DROPPED.test(char)) continue;
    const out = LETTERS[char] ?? char.normalize('NFKC').toLowerCase();
    for (const unit of out) {
      folded.text += unit;
      folded.starts.push(start);
      folded.ends.push(at);
    }
  }
  return folded;
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Phrases in which a common name is an ordinary word («لحسن الحظ» is "luckily"): never redacted. Folded, with the
 * letters joined to the front.
 */
const IDIOMS = ['لحسن الحظ', 'حسن الحظ', 'بحسن نيه', 'حسن النيه', 'حسن الخلق', 'حسن السير'].map(
  (idiom) => foldWithMap(idiom).text,
);

/** Social handles («حسابه @hassan_eg»): an `@` that does not continue a word, so not the `@` of an email. */
const HANDLE = /(?<![\p{L}\p{N}_.@])@[\p{L}\p{N}_.]{2,}/gu;

/** Contact details (phones, emails, links, account numbers) and social handles, as original spans. */
function contactSpans(text: string): { start: number; end: number }[] {
  const spans: { start: number; end: number }[] = findUnsafeSpans(text);
  for (const match of text.matchAll(HANDLE)) {
    const handle = match[0].replace(/\.+$/, '');
    const start = match.index;
    const end = start + handle.length;
    if (handle.length < 3 || spans.some((span) => span.start < end && start < span.end)) continue;
    spans.push({ start, end });
  }
  return spans;
}

/** The original spans of the person's names in `text`, whole words after the letters Arabic joins to their front. */
function nameSpans(text: string, names: readonly string[]): { start: number; end: number }[] {
  const folded = foldWithMap(text);
  // Longest first, so «حسن علي» goes before «حسن».
  const keys = [
    ...new Set(names.map((name) => foldWithMap(name.trim()).text).filter((key) => key.length >= 2)),
  ].sort((a, b) => b.length - a.length);
  const taken = new Uint8Array(folded.text.length);
  const spans: { start: number; end: number }[] = [];
  for (const key of keys) {
    const pattern = new RegExp(
      `(?<![\\p{L}\\p{N}])([وف]?[بلك]?(?:ال)?)(${escape(key)})(?![\\p{L}\\p{N}])`,
      'gu',
    );
    for (const match of folded.text.matchAll(pattern)) {
      const word = match.index;
      if (IDIOMS.some((idiom) => folded.text.startsWith(idiom, word))) continue;
      const start = word + (match[1] ?? '').length;
      const end = start + (match[2] ?? '').length;
      if (taken.subarray(start, end).some(Boolean)) continue;
      taken.fill(1, start, end);
      let originalEnd = folded.ends[end - 1] ?? text.length;
      // Marks and tatweel after the last letter belong to the name.
      while (originalEnd < text.length && DROPPED.test(text[originalEnd] ?? '')) originalEnd++;
      spans.push({ start: folded.starts[start] ?? 0, end: originalEnd });
    }
  }
  return spans.sort((a, b) => a.start - b.start);
}

/**
 * The fact as the model may see it. Contact details and social handles are cut out (`removeSpans`); then each name of
 * the person is «فلان»: compared folded (spelling variants, harakat, tatweel, case), as a whole word, also with the
 * letters Arabic joins to its front («و», «ف», «ب», «ل», «ك», «ال»), except in idioms such as «لحسن الحظ».
 */
export function redactFact(text: string, names: readonly string[]): string {
  const clean = removeSpans(text, contactSpans(text));
  let out = '';
  let at = 0;
  for (const { start, end } of nameSpans(clean, names)) {
    out += clean.slice(at, start) + PERSON_PLACEHOLDER;
    at = end;
  }
  return out + clean.slice(at);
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
   * `facts.sensitivity` resolved for the tenant. `null` when it cannot be resolved: the check is then the lexicon plus
   * a failed layer 2, so sensitive, as when the task is off.
   */
  task: ResolvedTask | null;
  /**
   * The `ai` budget state of the tenant (`readBudget`). The runner routes the task itself (`budgetRoute`): at the cap
   * the budget fallback is `greedy`, no model is asked, and the fact counts as sensitive.
   */
  budget: BudgetState;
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
  const timer = AbortSignal.timeout(deps.timeoutMs ?? FACT_SENSITIVITY_TIMEOUT_MS);
  try {
    if (deps.task === null || !deps.task.enabled) return { status: 'failed', reason: 'no_chain' };
    const route = budgetRoute(deps.task, deps.budget);
    if (route.kind !== 'models') return { status: 'failed', reason: 'no_chain' };
    const request = renderFactSensitivityRequest(input, deps.delimit);
    const answer = await deps.client.chat({
      task: route.task,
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
