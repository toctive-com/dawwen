// SPDX-License-Identifier: AGPL-3.0-only
// The composer of proactive nudges (E3 F3.7 Behavior 4, T3.7-04): `nudge.compose` words a nudge that a trigger proposed
// and the policy let through, in at most 140 characters; a deterministic ar/en template does it instead when the budget
// says so (03-ai §8.2 `degraded`/`capped` → `template`) or the model fails or answers something unusable. Both paths
// come out bidi-safe for a push, WhatsApp-to-self or email: every value the template puts in is isolated with
// `isolate()`, and Latin and digit runs inside Arabic (Arabic runs inside English) are isolated by `isolateRuns()`.
//
// Join point (T3.7-01, PR #261): a trigger's candidate carries ids and numbers in `data`; the worker's send step reads
// the item and the reader's settings, pre-renders the due label (`createDueFormat`) and builds `NudgeComposeInput`.
// `NudgeComposeTrigger['kind']` is a subset of core's `NudgeKind`; later kinds add a variant, a template and a section
// of the prompt (T5.4-03 `postponement`, T6.2-10 `capacity_drift`, T7.4-05, T8.3-03).
import {
  type AiClient,
  budgetRoute,
  type Message,
  NUDGE_MAX_CHARS,
  NUDGE_MAX_CTA,
  NUDGE_MAX_TITLE,
  type NudgeComposeResult,
  nudgeComposeResultSchema,
  type Prompt,
  type ResolvedTask,
  loadPrompt,
  renderPrompt,
  type UsageSubject,
} from '@dawwen/ai';
import { type BudgetState, untrustedSpans, trustedDetails } from '@dawwen/core';
import {
  createI18n,
  isolate,
  isolateRuns,
  type Locale,
  type Numerals,
  stripBidiControls,
  textDirection,
} from '@dawwen/i18n';
import { delimit, type DelimitOptions, isThirdParty, type Provenance } from '../context/delimit.js';
import { type AddressForm, renderPersona } from '../context/persona.js';

export const NUDGE_PROMPT_VERSION = '1';
/** Recent nudges the model sees, newest first (the caller orders them). */
export const MAX_NUDGE_HISTORY = 10;
/** An item title longer than this is cut with «…» in the template; the model gets it whole. */
export const MAX_TEMPLATE_TITLE = 60;
const MIN_TEMPLATE_TITLE = 12;
/** A due label is a few words (`formatDue`); a longer one is cut, so the template always fits 140 characters. */
export const MAX_TEMPLATE_DUE = 40;

/** What the trigger found, as code computed it. Only these values may reach the text as facts (03-ai §6.3 grounding). */
export type NudgeComposeTrigger =
  /** An open task whose deadline is near or passed; `due` is the label the app shows (`formatDue`). */
  | { kind: 'deadline_risk'; due: string; overdue: boolean }
  /** Captures waiting in the review inbox (F2.9). */
  | { kind: 'review_inbox'; count: number };
// TODO(T3.7-01, #261): once core exports `NudgeKind`, assert `NudgeComposeKind extends NudgeKind` at compile time.
export type NudgeComposeKind = NudgeComposeTrigger['kind'];

export interface NudgeComposeItem {
  title: string;
  /** Of the item (02 §2.5). Anything but `self` goes into the `<external_content>` block and only to ZDR providers. */
  provenance: Provenance;
}

export interface NudgeHistoryEntry {
  kind: string;
  hoursAgo: number;
  feedback: 'useful' | 'not_useful' | null;
}

export interface NudgeReader {
  locale: Locale;
  /** `address_gender`; unset gives neutral wording (D-101). */
  gender?: 'm' | 'f' | undefined;
  numerals?: Numerals | undefined;
  addressForm?: AddressForm | undefined;
}

/** The `{trigger, item, history}` of 03-ai §1.2, and who reads it. */
export interface NudgeComposeInput {
  trigger: NudgeComposeTrigger;
  /** Required by `deadline_risk`; `review_inbox` is about the inbox, not one item. */
  item: NudgeComposeItem | null;
  history: readonly NudgeHistoryEntry[];
  reader: NudgeReader;
}

/** The text of a nudge, ready for the payload: bidi-isolated, at most `NUDGE_MAX_CHARS` visible in title and body. */
export interface NudgeText {
  title: string;
  body: string;
  cta: string;
}

/** Why the template was used. */
export type NudgeFallback =
  /** The budget state routes the task to `template` (§8.2). */
  | 'budget'
  /** The call failed: every model of the chain, a timeout, or an answer outside the schema. `ai_usage` has it. */
  | 'failed'
  /** The answer was too long, or held a detail or a number that is not in the input (§7.3 rule 6, §6.3 grounding). */
  | 'rejected';

export type ComposedNudge = NudgeText &
  ({ source: 'model'; model: string } | { source: 'template'; fallback: NudgeFallback });

export interface NudgeRequest {
  messages: Message[];
  /** For `ChatRequest.thirdParty`: the item is someone else's text, so only providers that keep nothing get it. */
  thirdParty: boolean;
  promptVersion: string;
  /** The text the answer may take numbers and details from. */
  trusted: string[];
}

let cached: Prompt | undefined;
const prompt = () => (cached ??= loadPrompt('nudge.compose', NUDGE_PROMPT_VERSION));

/** Length as the reader sees it: without the isolates. */
export const visibleLength = (text: string) => [...stripBidiControls(text)].length;

const oneLine = (value: string) => stripBidiControls(value).replace(/\s+/g, ' ').trim();

function itemOf(input: NudgeComposeInput): NudgeComposeItem | null {
  if (input.trigger.kind === 'deadline_risk' && input.item === null) {
    throw new TypeError('nudge.compose: deadline_risk needs its item');
  }
  return input.item;
}

/** The facts of the trigger as the prompt shows them: the values code computed, nothing else. */
function factsOf(trigger: NudgeComposeTrigger): Record<string, string | number | boolean> {
  switch (trigger.kind) {
    case 'deadline_risk':
      return { due: oneLine(trigger.due), overdue: trigger.overdue };
    case 'review_inbox':
      return { count: trigger.count };
  }
}

const LANGUAGE: Record<Locale, string> = {
  ar: 'Egyptian Arabic',
  en: 'English',
};

export function renderNudgeRequest(
  input: NudgeComposeInput,
  options: DelimitOptions = {},
): NudgeRequest {
  const item = itemOf(input);
  const facts = JSON.stringify(factsOf(input.trigger));
  const history = input.history
    .slice(0, MAX_NUDGE_HISTORY)
    .map(({ kind, hoursAgo, feedback }) =>
      [oneLine(kind), String(Math.max(0, Math.round(hoursAgo))), feedback ?? '-'].join('|'),
    );
  const system = renderPrompt(prompt(), {
    persona: renderPersona(input.reader),
    language: LANGUAGE[input.reader.locale],
    trigger: `kind: ${input.trigger.kind}\nfacts: ${facts}`,
    history: history.join('\n') || '(none)',
  });
  const title = item === null ? null : oneLine(item.title);
  return {
    messages: [
      { role: 'system', content: system },
      {
        role: 'user',
        content:
          item === null || title === null
            ? '(no item)'
            : delimit(title, 'item_title', item.provenance, options),
      },
    ],
    thirdParty: item !== null && isThirdParty(item.provenance),
    promptVersion: NUDGE_PROMPT_VERSION,
    // Someone else's title is not trusted for details (§7.3 rule 6); its digits still ground a number.
    trusted: [facts, ...(item?.provenance === 'self' && title !== null ? [title] : [])],
  };
}

const DIGIT = /\p{Nd}/u;

/**
 * The value of a decimal digit of any script. Unicode encodes every such digit in a run of ten from 0 to 9, and runs
 * that touch each other are whole runs too, so the distance to the start of the contiguous block, modulo ten, is it.
 */
function digitValue(char: string): number {
  const code = char.codePointAt(0) ?? 0;
  let back = 0;
  while (DIGIT.test(String.fromCodePoint(code - back - 1))) back += 1;
  return back % 10;
}

/**
 * The numbers of a text, in Western digits: NFKC first (full-width «９», mathematical digits), then every other decimal
 * digit (Arabic-Indic, Persian, Bengali, Devanagari…) by its value, so no script slips past the grounding check.
 */
export function numbersIn(text: string): string[] {
  const western = text
    .normalize('NFKC')
    .replace(/\p{Nd}/gu, (digit) => (/[0-9]/.test(digit) ? digit : String(digitValue(digit))));
  return western.match(/[0-9]+/g) ?? [];
}

/**
 * The model's answer made safe for a payload, or null when it must not be sent: too long, a link, phone, email or
 * payment detail that no trusted field holds (§7.3 rule 6, the T3.4-92 validators build on this), or a number that is
 * not in the input (§6.3 numeric grounding).
 */
export function finishModelNudge(
  answer: NudgeComposeResult,
  input: NudgeComposeInput,
  request: Pick<NudgeRequest, 'trusted'>,
): NudgeText | null {
  const title = oneLine(answer.title);
  const body = oneLine(answer.body);
  const cta = oneLine(answer.cta);
  if (!title || !body || !cta) return null;
  if ([...title].length > NUDGE_MAX_TITLE || [...cta].length > NUDGE_MAX_CTA) return null;
  if ([...title].length + [...body].length > NUDGE_MAX_CHARS) return null;

  const trusted = trustedDetails(request.trusted);
  if ([title, body, cta].some((text) => untrustedSpans(text, trusted).length > 0)) return null;
  const known = new Set(
    [...request.trusted, input.item?.title ?? ''].flatMap((text) => numbersIn(text)),
  );
  if ([title, body, cta].some((text) => numbersIn(text).some((n) => !known.has(n)))) return null;

  const direction = textDirection(input.reader.locale);
  return {
    title: isolateRuns(title, direction),
    body: isolateRuns(body, direction),
    cta: isolateRuns(cta, direction),
  };
}

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** `text` cut to `max` user-perceived characters with «…», never inside a letter and its marks or an emoji. */
function cut(text: string, max: number): string {
  const parts = [...graphemes.segment(text)].map(({ segment }) => segment);
  return parts.length <= max
    ? text
    : `${parts
        .slice(0, max - 1)
        .join('')
        .trimEnd()}…`;
}

/** The deterministic text of a nudge (03-ai §1.2 budget fallback `template`), in the reader's language. */
export function renderNudgeTemplate(input: NudgeComposeInput): NudgeText {
  const item = itemOf(input);
  const { locale, gender, numerals } = input.reader;
  const { t } = createI18n({ locale, gender, ...(numerals ? { numerals } : {}) });
  const direction = textDirection(locale);
  const trigger = input.trigger;

  const text = (titleMax: number): NudgeText => {
    switch (trigger.kind) {
      case 'deadline_risk':
        return {
          title: t(
            trigger.overdue ? 'nudges.deadline_risk.title_overdue' : 'nudges.deadline_risk.title',
          ),
          body: t('nudges.deadline_risk.body', {
            title: isolate(cut(oneLine(item?.title ?? ''), titleMax)),
            due: isolate(cut(oneLine(trigger.due), MAX_TEMPLATE_DUE)),
          }),
          cta: t('nudges.deadline_risk.cta'),
        };
      case 'review_inbox':
        return {
          title: t('nudges.review_inbox.title', { count: trigger.count }),
          body: t('nudges.review_inbox.body', { count: trigger.count }),
          cta: t('nudges.review_inbox.cta'),
        };
    }
  };

  // A long title is cut further until title and body fit the push (F3.7 Behavior 4).
  let titleMax = MAX_TEMPLATE_TITLE;
  let nudge = text(titleMax);
  while (
    visibleLength(nudge.title) + visibleLength(nudge.body) > NUDGE_MAX_CHARS &&
    titleMax > MIN_TEMPLATE_TITLE
  ) {
    titleMax -= 4;
    nudge = text(titleMax);
  }
  // ICU writes counts with `#`; the post-step isolates them and leaves the isolated values as they are.
  return {
    title: isolateRuns(nudge.title, direction),
    body: isolateRuns(nudge.body, direction),
    cta: isolateRuns(nudge.cta, direction),
  };
}

export interface ComposeDeps {
  client: Pick<AiClient, 'chat'>;
  /** `nudge.compose` as the registry resolves it for the tenant. */
  task: ResolvedTask;
  /** The `ai` budget state of the tenant (`readBudget`): the switch between the model and the template. */
  budget: BudgetState;
  tenantId: string;
  userId?: string | undefined;
  subject?: UsageSubject | undefined;
  signal?: AbortSignal | undefined;
  delimit?: DelimitOptions;
}

/** The text of one nudge: from the model when the budget allows and the answer is usable, else from the template. */
export async function composeNudge(
  input: NudgeComposeInput,
  deps: ComposeDeps,
): Promise<ComposedNudge> {
  const template = (fallback: NudgeFallback): ComposedNudge => ({
    ...renderNudgeTemplate(input),
    source: 'template',
    fallback,
  });
  const route = budgetRoute(deps.task, deps.budget);
  if (route.kind !== 'models') return template('budget');

  const request = renderNudgeRequest(input, deps.delimit);
  let answer;
  try {
    answer = await deps.client.chat({
      task: route.task,
      tenantId: deps.tenantId,
      userId: deps.userId,
      subject: deps.subject,
      messages: request.messages,
      thirdParty: request.thirdParty,
      output: { name: 'nudge', schema: nudgeComposeResultSchema },
      signal: deps.signal,
    });
  } catch (error) {
    // A cancelled send is not a failure of the model: the caller stops.
    if (deps.signal?.aborted) throw error;
    // The client records the failure in `ai_usage` (F3.7 AC5); the owner still gets the nudge.
    return template('failed');
  }
  const text = finishModelNudge(answer.output, input, request);
  return text === null ? template('rejected') : { ...text, source: 'model', model: answer.model };
}
