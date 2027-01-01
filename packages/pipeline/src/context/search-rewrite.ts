// SPDX-License-Identifier: AGPL-3.0-only
// The context of `search.rewrite` (03-ai §1.2, F3.5 Behavior 4): people and workspaces as handles `P<n>` / `W<n>`
// (§5.3 rule 1) and the question in a delimited block (§7.3 rules 3 and 6). The answer becomes a search plan here:
// handles map back to ids (an unknown one is dropped, never trusted) and the time phrase is resolved by F2.4
// (`resolveEgyptianExpression`), never by the model. A failed rewrite falls back to the question as the one query.
import {
  addDays,
  compareDates,
  daysBetween,
  fromWire,
  isoDate,
  type LocalDate,
  localDateOf,
  normalizeArabic,
  parseIsoDate,
  type ResolveContext,
  type ResolvedValue,
  type Resolution,
  resolveEgyptianExpression,
  type RuleId,
  userDay,
  weekdayOf,
  type WhenSpec,
} from '@dawwen/core';
import {
  loadPrompt,
  type Message,
  type Prompt,
  renderPrompt,
  type SearchDirection,
  type SearchRewrite,
} from '@dawwen/ai';
import { egyptianDates } from '../lexicon/egyptian.js';
import { delimit, type DelimitOptions, isThirdParty, type Provenance } from './delimit.js';

export const SEARCH_REWRITE_PROMPT_VERSION = '1';

/** 03-ai §5.5 and the 3k input budget of the task (§8.2): the caller orders people most relevant first. */
export const MAX_SEARCH_PEOPLE = 40;
const MAX_TERMS = 8;

export interface SearchPerson {
  id: string;
  name: string;
  /** Owner-provenance or confirmed aliases only (F2.6 Behavior 5): the caller filters them. */
  aliases: readonly string[];
}

export interface SearchWorkspace {
  id: string;
  kind: 'business' | 'personal';
  name: string;
  nameEn: string | null;
  /** Owner-provenance or confirmed aliases only. */
  aliases: readonly string[];
}

export interface SearchRewriteInput {
  question: string;
  /** `self` for a question the owner typed or said; anything else goes into the `<external_content>` block. */
  provenance: Provenance;
  /**
   * When the question was asked, with the zone and the settings that decide its user-day (D-037: before Fajr it is
   * still yesterday). Only the day is shown to the model; it never resolves a date.
   */
  clock: Pick<ResolveContext, 'now' | 'zone' | 'time_prefs' | 'prayer_times'>;
  people: readonly SearchPerson[];
  workspaces: readonly SearchWorkspace[];
}

export interface SearchRewriteHandles {
  people: ReadonlyMap<string, string>;
  workspaces: ReadonlyMap<string, string>;
}

export interface SearchRewriteRequest {
  messages: Message[];
  handles: SearchRewriteHandles;
  /** For `ChatRequest.thirdParty`. */
  thirdParty: boolean;
  promptVersion: string;
}

/** Inclusive days in the user's zone (`YYYY-MM-DD`); `null` is an open end. */
export interface SearchDateRange {
  from: string | null;
  to: string | null;
}

export type SearchTimeIssue =
  /** `fromWire` or the resolver refused the spec (§5.4.3 trigger 1), or its `raw` holds no date word: no filter. */
  | 'invalid'
  /** A repeat, a vague time or a rule not built yet: no date filter. */
  | 'unsupported';

export interface SearchTime {
  raw: string;
  /** The F2.4 row that decided it, for the explanation; null when it was not resolved. */
  rule: RuleId | null;
  issue: SearchTimeIssue | null;
  /** R16/R21: the day comes from a calendar row the owner has not confirmed. */
  calendarUnconfirmed: Resolution['calendar_unconfirmed'] | null;
}

export interface SearchPlan {
  /** One to three, the time phrase removed, duplicates dropped. */
  queries: string[];
  filters: {
    personIds: string[];
    workspaceIds: string[];
    dates: SearchDateRange | null;
    direction: SearchDirection;
  };
  time: SearchTime | null;
  /** Handles of the answer that were not in the request (the hallucinated-reference metric, 03-ai §6.4). */
  unknownHandles: string[];
  /** False for the fallback plan (F3.5 "AI": the rewrite failed, so the raw question is the one query). */
  rewritten: boolean;
}

let cached: Prompt | undefined;
const prompt = () => (cached ??= loadPrompt('search.rewrite', SEARCH_REWRITE_PROMPT_VERSION));

/** One line per entity: the separators of the format never appear inside a value. */
const clean = (value: string) =>
  value
    .replace(/[\r\n|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const terms = (values: readonly string[]) =>
  values
    .slice(0, MAX_TERMS)
    .map((value) => clean(value.replace(/[,،]/g, ' ')))
    .filter(Boolean)
    .join(', ');

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const WEEKDAYS_AR = ['الحد', 'الاتنين', 'التلات', 'الأربع', 'الخميس', 'الجمعة', 'السبت'];

export function renderSearchRewriteRequest(
  input: SearchRewriteInput,
  options: DelimitOptions = {},
): SearchRewriteRequest {
  const people = new Map<string, string>();
  const workspaces = new Map<string, string>();
  const personLines: string[] = [];
  const workspaceLines: string[] = [];

  for (const person of input.people.slice(0, MAX_SEARCH_PEOPLE)) {
    const handle = `P${String(people.size + 1)}`;
    people.set(handle, person.id);
    personLines.push([handle, clean(person.name), `aliases: ${terms(person.aliases)}`].join('|'));
  }
  for (const workspace of input.workspaces) {
    const handle = `W${String(workspaces.size + 1)}`;
    workspaces.set(handle, workspace.id);
    workspaceLines.push(
      [
        handle,
        workspace.kind,
        clean(workspace.name),
        workspace.nameEn ? clean(workspace.nameEn) : '-',
        `aliases: ${terms(workspace.aliases)}`,
      ].join('|'),
    );
  }

  const today = userDay(input.clock).date;
  const weekday = weekdayOf(today);
  const system = renderPrompt(prompt(), {
    now: `${WEEKDAYS_AR[weekday] ?? ''} ${isoDate(today)} (${WEEKDAYS[weekday] ?? ''})`,
    people: personLines.join('\n') || '(none)',
    workspaces: workspaceLines.join('\n') || '(none)',
  });
  return {
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: delimit(input.question, 'question', input.provenance, options) },
    ],
    handles: { people, workspaces },
    thirdParty: isThirdParty(input.provenance),
    promptVersion: SEARCH_REWRITE_PROMPT_VERSION,
  };
}

/** F3.5 "AI": when the rewrite fails, the raw question is the one query and nothing is filtered. */
export function fallbackSearchPlan(question: string): SearchPlan {
  return {
    queries: [clean(question)].filter(Boolean),
    filters: { personIds: [], workspaceIds: [], dates: null, direction: 'any' },
    time: null,
    unknownHandles: [],
    rewritten: false,
  };
}

/** Maps the answer's handles back to ids and resolves its time phrase against `ctx` (the asker's clock and settings). */
export function resolveSearchRewrite(
  answer: SearchRewrite,
  handles: SearchRewriteHandles,
  question: string,
  ctx: ResolveContext,
): SearchPlan {
  const unknownHandles: string[] = [];
  const ids = (list: readonly string[], map: ReadonlyMap<string, string>) => {
    const found: string[] = [];
    for (const handle of list) {
      const id = map.get(handle);
      if (id === undefined) unknownHandles.push(handle);
      else if (!found.includes(id)) found.push(id);
    }
    return found;
  };
  const personIds = ids(answer.people, handles.people);
  const workspaceIds = ids(answer.workspaces, handles.workspaces);

  const [wire] = answer.when;
  const resolved = wire === undefined ? null : resolveTime(wire, question, answer.direction, ctx);
  // The phrase leaves the queries only when it holds a date word: a bogus `raw` («حسن») must not gut them.
  const raw = resolved?.time.raw ?? '';
  const queries = cleanQueries(answer.queries, hasDateWord(raw) ? raw : null);
  return {
    queries: queries.length > 0 ? queries : fallbackSearchPlan(question).queries,
    filters: {
      personIds,
      workspaceIds,
      dates: resolved?.dates ?? null,
      direction: answer.direction,
    },
    time: resolved?.time ?? null,
    unknownHandles,
    rewritten: true,
  };
}

/** Whether the text holds a date word of the Egyptian date lexicon (Arabic, English, Franco, written dates). */
const hasDateWord = (text: string) => egyptianDates.findDateMentions(text).length > 0;

/** Trims, removes the time phrase (it is a filter, not a word to match) and drops duplicates after Arabic folding. */
function cleanQueries(queries: readonly string[], raw: string | null): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const query of queries) {
    const text = clean(raw ? query.split(raw).join(' ') : query);
    const key = normalizeArabic(text);
    if (!text || seen.has(key)) continue;
    seen.add(key);
    out.push(text);
  }
  return out;
}

interface Span {
  start: LocalDate;
  end: LocalDate;
}

const DAY = 86_400_000;
/** A Gregorian or Hijri year back: the last occurrence of a yearly phrase («5/1», «رمضان») is in it. */
const YEAR_BACK = 365 * DAY;

function resolveTime(
  wire: unknown,
  question: string,
  direction: SearchDirection,
  ctx: ResolveContext,
): { time: SearchTime; dates: SearchDateRange | null } {
  const raw = (wire as { raw?: unknown }).raw;
  const time = (fields: Partial<SearchTime>): SearchTime => ({
    raw: typeof raw === 'string' ? raw : '',
    rule: null,
    issue: null,
    calendarUnconfirmed: null,
    ...fields,
  });
  const parsed = fromWire(wire, question);
  if (!parsed.ok) return { time: time({ issue: 'invalid' }), dates: null };
  const { spec } = parsed;
  if (spec.recurrence !== null || spec.fuzzy !== null) {
    return { time: time({ issue: 'unsupported' }), dates: null };
  }
  // A phrase without a date word is not a time phrase, whatever anchor the model gave it: no filter from it.
  if (!hasDateWord(spec.raw)) return { time: time({ issue: 'invalid' }), dates: null };

  const span = spanOf(spec, direction, ctx);
  if (!span.ok) return { time: time({ issue: span.issue }), dates: null };
  const { resolution } = span;
  const info = time({
    rule: resolution.rule,
    calendarUnconfirmed: resolution.calendar_unconfirmed ?? null,
  });
  const { start, end } = span.span;
  switch (spec.relation) {
    case 'before':
      return { time: info, dates: { from: null, to: isoDate(addDays(start, -1)) } };
    case 'after':
      return { time: info, dates: { from: isoDate(addDays(end, 1)), to: null } };
    case 'by':
      return { time: info, dates: { from: null, to: isoDate(end) } };
    case 'on':
    case 'range':
      return { time: info, dates: { from: isoDate(start), to: isoDate(end) } };
  }
}

type SpanResult =
  { ok: true; span: Span; resolution: Resolution } | { ok: false; issue: SearchTimeIssue };

/**
 * The days the phrase covers, before its relation: `before`/`after`/`by` resolve their anchor as `on`, and the relation
 * is applied to the span. Role `log` looks back (F2.4: «الصبح» said at 10:00 is this morning's) and role `start`
 * forward; both make a week or a month its whole span rather than its deadline day.
 */
function spanOf(spec: WhenSpec, direction: SearchDirection, ctx: ResolveContext): SpanResult {
  const anchor: WhenSpec = {
    ...spec,
    role: direction === 'past' ? 'log' : 'start',
    relation: spec.relation === 'range' ? 'range' : 'on',
  };
  const ahead = resolveSpan(anchor, ctx);
  if (!ahead.ok || direction === 'upcoming') return ahead;
  // The user-day, not the calendar day (D-037): «السبت» asked Saturday 01:00 before Fajr has not happened yet.
  const today = userDay(ctx).date;
  if (compareDates(ahead.span.start, today) <= 0) return ahead;
  // A phrase with a past and a coming occurrence («الخميس», «5/1», «رمضان»): a question about the past means the last
  // one («عملت إيه الخميس» asked on Tuesday is last Thursday), a question that does not say means the nearer one. F2.4
  // still decides the days: the spec is resolved again as «اللي فات», or from a year back.
  let back: SpanResult | null = null;
  const plain = spec.qualifier === null || spec.qualifier === 'plain' || spec.qualifier === 'this';
  if (spec.anchor === 'weekday' && plain) {
    back = resolveSpan({ ...anchor, qualifier: 'last' }, ctx);
  } else if (
    spec.anchor === 'hijri_event' ||
    (spec.anchor === 'date' && spec.date !== null && spec.date.year === null)
  ) {
    back = resolveSpan(anchor, { ...ctx, now: new Date(ctx.now.getTime() - YEAR_BACK) });
  }
  if (!back?.ok || compareDates(back.span.start, today) > 0) return ahead;
  if (direction === 'past') return back;
  const distance = (span: Span) =>
    Math.min(Math.abs(daysBetween(today, span.start)), Math.abs(daysBetween(today, span.end)));
  return distance(back.span) < distance(ahead.span) ? back : ahead;
}

function resolveSpan(spec: WhenSpec, ctx: ResolveContext): SpanResult {
  const result = resolveEgyptianExpression(spec, ctx);
  if (!result.ok) {
    return { ok: false, issue: result.reason === 'invalid' ? 'invalid' : 'unsupported' };
  }
  const { resolution } = result;
  // Two readings the user would be asked about (R07): search both.
  const values = resolution.ambiguity?.options.map(({ value }) => value) ?? [resolution.value];
  let span: Span | null = null;
  for (const value of values) {
    const one = daysOf(value, ctx.zone);
    if (one === null) return { ok: false, issue: 'unsupported' };
    span =
      span === null
        ? one
        : {
            start: compareDates(one.start, span.start) < 0 ? one.start : span.start,
            end: compareDates(one.end, span.end) > 0 ? one.end : span.end,
          };
  }
  return span === null ? { ok: false, issue: 'unsupported' } : { ok: true, span, resolution };
}

/** The days of a resolved value in the user's zone; instants count as their day. */
function daysOf(value: ResolvedValue, zone: string): Span | null {
  const day = (text: string) =>
    text.includes('T') ? localDateOf(new Date(text), zone) : parseIsoDate(text);
  switch (value.kind) {
    case 'date': {
      const date = day(value.date);
      return date && { start: date, end: date };
    }
    case 'instant': {
      const date = day(value.at);
      return date && { start: date, end: date };
    }
    case 'range': {
      const start = day(value.start);
      const end = day(value.end);
      return start && end ? { start, end } : null;
    }
    case 'recurrence':
    case 'fuzzy':
      return null;
  }
}
