// SPDX-License-Identifier: AGPL-3.0-only
// The context of `close.day` (03-ai §1.2, F5.3 Behavior 2.3 and "AI", T5.3-04): the plan's entries as `L<n>` handles and
// the day's other open items as `I<n>`, taken from the plan's persisted `plans.summary.handle_map` so the brief, the
// plan and this turn share one set of handles (F5.1 Behavior 6, 03-ai §5.3 rule 1). Titles derived from someone else's
// text go into an `external_content` block and the call only to providers that keep nothing (§7.3 rule 6, 02 §9.3 rule
// 2a). The answer becomes a preview here: handles map back to ids (unknown or out-of-context ones are dropped and
// counted), and every day is resolved by F2.4 (`fromWire` → `resolveEgyptianExpression`) against the user-day (D-037,
// D-114), never by the model. A failed or partial parse sends the owner to the tap list (F5.3 "AI").
import {
  compareDates,
  findUnsafeSpans,
  fromWire,
  isWorkday,
  isoDate,
  type LocalDate,
  localDateOf,
  nextWorkday as nextWorkdayAfter,
  normalizeArabic,
  numbersIn,
  parseIsoDate,
  postponeTarget,
  type DayOff,
  type Resolution,
  type ResolveContext,
  type ResolvedValue,
  resolveEgyptianExpression,
  type RuleId,
  toWesternDigits,
  userDay,
  weekdayOf,
  type WhenSpec,
  type WhenSpecWire,
} from '@dawwen/core';
import {
  type CloseDayAction,
  type CloseDayResult,
  type CloseDayUnderstood,
  ITEM_HANDLE,
  loadPrompt,
  NO_WHEN,
  type Message,
  PLAN_ENTRY_HANDLE,
  type Prompt,
  renderPrompt,
} from '@dawwen/ai';
import { delimit, delimitExternal, type DelimitOptions } from './delimit.js';
import { isTrustedField, type TaintableField } from './untrusted.js';

export const CLOSE_DAY_PROMPT_VERSION = '1';

/** F5.1: a plan holds at most 40 entries; the open items outside it are capped so the input stays near 8k tokens (§8.5). */
export const MAX_CLOSE_DAY_ENTRIES = 40;
export const MAX_CLOSE_DAY_OPEN_ITEMS = 20;
/** The largest number a handle of the schema can carry (`/^L\d{1,3}$/`). */
const MAX_HANDLE_NUMBER = 999;
const MAX_TITLE_CHARS = 120;
const EXTERNAL_TITLE = '(see external block)';

/** `plans.summary.handle_map` (F5.1 Behavior 6): `I<n>`/`H<n>`/`L<n>` → id. */
export type PlanHandleMap = Readonly<Record<string, string>>;

export interface CloseDayEntry {
  /** `plan_entries.id`. */
  id: string;
  /** The title of its item or habit. */
  title: string;
  /** `open`: not finished; `done`: its item was completed within the plan's user-day (F5.3 Behavior 2.1). */
  status: 'open' | 'done';
  /** The item's `tainted_fields` (02 §2.4); a habit's title is the owner's, so `[]`. */
  taintedFields: readonly TaintableField[];
}

export interface CloseDayOpenItem {
  /** `items.id`. */
  id: string;
  title: string;
  taintedFields: readonly TaintableField[];
}

export interface CloseDayInput {
  /** What the owner said (the F2.1 transcript) or typed. Always the owner's own words. */
  answer: string;
  /** `plans.period_start` of the plan being closed (the user-day it was made for). */
  planDay: LocalDate;
  /** The entries of the plan, in plan order; the caller passes at most `MAX_CLOSE_DAY_ENTRIES`. */
  entries: readonly CloseDayEntry[];
  /** Today's open items that are not in the plan, most relevant first. */
  openItems: readonly CloseDayOpenItem[];
  /** `plans.summary.handle_map`; null for a plan made before handles were kept. */
  handleMap: PlanHandleMap | null;
}

export interface CloseDayHandles {
  /** `L<n>` → plan entry, for the entries in this request only. */
  entries: ReadonlyMap<string, CloseDayEntry>;
  /** `I<n>` → open item, for the items in this request only. */
  items: ReadonlyMap<string, CloseDayOpenItem>;
}

export interface CloseDayRequest {
  messages: Message[];
  handles: CloseDayHandles;
  /** The persisted map with the handles this request added; write it back when `handleMapGrew`. */
  handleMap: PlanHandleMap;
  handleMapGrew: boolean;
  /** For `ChatRequest.thirdParty`: a title derived from someone else's text is in the prompt. */
  thirdParty: boolean;
  promptVersion: string;
}

/** One line per entity: the separators of the format never appear inside a value. */
const clean = (value: string) =>
  value
    .replace(/[\r\n|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const title = (value: string) => clean(value).slice(0, MAX_TITLE_CHARS);

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const WEEKDAYS_AR = ['الحد', 'الاتنين', 'التلات', 'الأربع', 'الخميس', 'الجمعة', 'السبت'];

let cached: Prompt | undefined;
const prompt = () => (cached ??= loadPrompt('close.day', CLOSE_DAY_PROMPT_VERSION));

/**
 * Handles of one kind: the persisted handle of an id is kept, a new id gets the next number after every handle of that
 * kind in the map, so a handle never names two ids across the turns of one plan.
 */
function assignHandles<T extends { id: string }>(
  prefix: 'L' | 'I',
  pattern: RegExp,
  things: readonly T[],
  map: Record<string, string>,
): Map<string, T> {
  const byId = new Map<string, string>();
  let last = 0;
  for (const [handle, id] of Object.entries(map)) {
    if (!pattern.test(handle)) continue;
    byId.set(id, handle);
    last = Math.max(last, Number(handle.slice(1)));
  }
  const out = new Map<string, T>();
  for (const thing of things) {
    let handle = byId.get(thing.id);
    if (handle === undefined) {
      if (last >= MAX_HANDLE_NUMBER) continue;
      last += 1;
      handle = `${prefix}${String(last)}`;
      map[handle] = thing.id;
      byId.set(thing.id, handle);
    }
    // The same id twice in the input is one line.
    if (!out.has(handle)) out.set(handle, thing);
  }
  return out;
}

export function renderCloseDayRequest(
  input: CloseDayInput,
  options: DelimitOptions = {},
): CloseDayRequest {
  const persisted = input.handleMap ?? {};
  const map: Record<string, string> = { ...persisted };
  const entries = assignHandles(
    'L',
    PLAN_ENTRY_HANDLE,
    input.entries.slice(0, MAX_CLOSE_DAY_ENTRIES),
    map,
  );
  const items = assignHandles(
    'I',
    ITEM_HANDLE,
    input.openItems.slice(0, MAX_CLOSE_DAY_OPEN_ITEMS),
    map,
  );

  const external: string[] = [];
  const line = (
    handle: string,
    thing: { title: string; taintedFields: readonly TaintableField[] },
  ) => {
    if (isTrustedField(thing, 'title')) return title(thing.title);
    external.push(`${handle}|${title(thing.title)}`);
    return EXTERNAL_TITLE;
  };
  const entryLines = [...entries].map(([handle, entry]) =>
    [handle, line(handle, entry), entry.status].join('|'),
  );
  const itemLines = [...items].map(([handle, item]) => [handle, line(handle, item)].join('|'));

  const weekday = weekdayOf(input.planDay);
  const system = renderPrompt(prompt(), {
    plan_day: `${WEEKDAYS_AR[weekday] ?? ''} ${isoDate(input.planDay)} (${WEEKDAYS[weekday] ?? ''})`,
    entries: entryLines.join('\n') || '(none)',
    open_items: itemLines.join('\n') || '(none)',
  });
  const blocks = [delimit(input.answer, 'answer', 'self', options)];
  if (external.length > 0) blocks.push(delimitExternal(external.join('\n'), options).block);
  return {
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: blocks.join('\n\n') },
    ],
    handles: { entries, items },
    handleMap: map,
    handleMapGrew: Object.keys(map).length > Object.keys(persisted).length,
    thirdParty: external.length > 0,
    promptVersion: CLOSE_DAY_PROMPT_VERSION,
  };
}

/** Why a move of the answer became no preview row. */
export type DroppedReason =
  /** A handle not in this request (invented, or of another plan): the hallucinated-reference metric (03-ai §6.4). */
  | 'unknown_handle'
  /** A later move of the answer names the same entry; the last one wins («لا استنى، خليها الخميس»). */
  | 'duplicate'
  /**
   * The entry is done already (also when it was completed on another device during the ritual): its move is discarded
   * (F5.3 edge case) and the owner settles it in the tap list if it was not done after all.
   */
  | 'settled';

export interface DroppedMove {
  handle: string;
  action: CloseDayAction;
  reason: DroppedReason;
}

export type CloseDayDateIssue =
  /** `fromWire` or the resolver refused the spec (03-ai §5.4.3 trigger 1). */
  | 'invalid'
  /** A repeat, a vague time, a rule not built yet, or a value without a day. */
  | 'unsupported'
  /** The day is not after the plan's day («النهارده» said before Fajr is still the plan's day, D-114). */
  | 'not_later';

/** What the owner must still do before the move can be applied. */
export type CloseDayNeed =
  /** Pick the day in the date picker (the spoken day could not be used). */
  | 'date'
  /** Pick between the readings of the day (R07: which Thursday). */
  | 'reading'
  /** Pick the person (F8.3): the answer named none, or the name could not be used. */
  | 'person'
  /** An open item outside the plan, matched from the answer (F5.3 edge case): confirm it is the one. */
  | 'confirm';

export interface CloseDayTarget {
  /** `YYYY-MM-DD` in the user's zone, for `postponeItem.to_date`; null when the owner must pick it. */
  date: string | null;
  /**
   * `next_workday`: no day said (the next workday after the plan's day, never before the current user-day) or a spoken
   * «بكرة» (`postponeTarget`: the next workday after the user-day).
   */
  source: 'next_workday' | 'spoken';
  /** The F2.4 row that decided a spoken day, for the explanation. */
  rule: RuleId | null;
  /** R07: every reading's day, the default first; empty when there is one. */
  readings: string[];
  rolloverApplied: boolean;
  calendarUnconfirmed: Resolution['calendar_unconfirmed'] | null;
  issue: CloseDayDateIssue | null;
}

export interface CloseDayPreviewMove {
  handle: string;
  /** `plan_entries.id` for a plan entry, `items.id` for an extra move. */
  id: string;
  kind: 'entry' | 'item';
  action: CloseDayAction;
  /** `move` only. */
  target: CloseDayTarget | null;
  /** `delegate` only: the name as said, when it is in the answer and carries no contact detail. */
  personMention: string | null;
  needs: CloseDayNeed[];
}

export interface CloseDayPreview {
  moves: CloseDayPreviewMove[];
  /** Matched to open items outside the plan: always `needs: ['confirm']`. */
  extraMoves: CloseDayPreviewMove[];
  /** Empty when it held a number that is not in the owner's input or the preview's counts, a link or a contact detail. */
  summary: string;
  /** At most one usable insight for the summary card (F5.3 Behavior 2.5), same checks. */
  insights: string[];
  dropped: DroppedMove[];
  /** The handles of `dropped` with reason `unknown_handle`, for `ai_usage` and the eval (03-ai §6.4). */
  unknownHandles: string[];
  /**
   * `all`: the preview holds the whole answer. `part`: show it, with «مفهمتش كله — كمّل بإيدك» and the tap list for
   * the rest. `none`: nothing usable, or the call failed: the tap list with the same toast (F5.3 "AI").
   */
  understood: CloseDayUnderstood;
}

export interface CloseDayResolveOptions {
  /** The days-off resolver of T7.2-02 (D-041), once it exists: the next workday skips confirmed holidays. */
  dayOff?: DayOff;
}

/** F5.3 "AI": an unparseable answer, a failed call or no network: the tap list with a toast, nothing applied. */
export function closeDayFallback(): CloseDayPreview {
  return {
    moves: [],
    extraMoves: [],
    summary: '',
    insights: [],
    dropped: [],
    unknownHandles: [],
    understood: 'none',
  };
}

/**
 * Maps the answer's handles back to ids and resolves each day against `ctx` (the owner's clock when they answered, with
 * the zone, the rollover setting, the prayer times and the work week). Nothing is applied here: the result is the diff
 * preview of F5.3 Behavior 2.3.
 */
export function resolveCloseDayAnswer(
  answer: CloseDayResult,
  request: Pick<CloseDayRequest, 'handles'>,
  input: Pick<CloseDayInput, 'answer' | 'planDay' | 'entries' | 'openItems'>,
  ctx: ResolveContext,
  options: CloseDayResolveOptions = {},
): CloseDayPreview {
  if (answer.understood === 'none') return closeDayFallback();
  const { handles } = request;
  const dropped: DroppedMove[] = [];
  const drop = (handle: string, action: CloseDayAction, reason: DroppedReason) =>
    dropped.push({ handle, action, reason });

  const lastOf = <M extends { action: CloseDayAction }>(
    list: readonly M[],
    handleOf: (move: M) => string,
  ) => {
    const last = new Map<string, M>();
    for (const move of list) {
      const handle = handleOf(move);
      const before = last.get(handle);
      if (before !== undefined) drop(handle, before.action, 'duplicate');
      last.delete(handle);
      last.set(handle, move);
    }
    return last;
  };

  const moves: CloseDayPreviewMove[] = [];
  for (const [handle, move] of lastOf(answer.moves, ({ entry }) => entry)) {
    const entry = handles.entries.get(handle);
    if (entry === undefined) drop(handle, move.action, 'unknown_handle');
    // «Done» on a done entry changes nothing, and any other action on it is discarded (F5.3 edge case).
    else if (entry.status === 'done') drop(handle, move.action, 'settled');
    else moves.push(previewMove(handle, entry.id, 'entry', move, input, ctx, options));
  }
  const extraMoves: CloseDayPreviewMove[] = [];
  for (const [handle, move] of lastOf(answer.extra_moves, ({ item }) => item)) {
    const item = handles.items.get(handle);
    if (item === undefined) drop(handle, move.action, 'unknown_handle');
    else {
      const preview = previewMove(handle, item.id, 'item', move, input, ctx, options);
      extraMoves.push({ ...preview, needs: ['confirm', ...preview.needs] });
    }
  }

  const unknownHandles = dropped
    .filter(({ reason }) => reason === 'unknown_handle')
    .map(({ handle }) => handle);
  const grounding = groundingOf(input, moves, extraMoves);
  const usable = (text: string) => (isGrounded(text, grounding) ? clean(text) : '');
  const insights = answer.insights.map(usable).filter(Boolean).slice(0, 1);
  const unusableDays = [...moves, ...extraMoves].some(
    ({ target }) => target?.issue !== null && target?.issue !== undefined,
  );
  const settled = dropped.some(({ reason }) => reason === 'settled');
  const empty = moves.length === 0 && extraMoves.length === 0;
  return {
    moves,
    extraMoves,
    summary: empty ? '' : usable(answer.summary),
    insights: empty ? [] : insights,
    dropped,
    unknownHandles,
    understood: empty
      ? 'none'
      : answer.understood === 'part' || unknownHandles.length > 0 || unusableDays || settled
        ? 'part'
        : 'all',
  };
}

function previewMove(
  handle: string,
  id: string,
  kind: 'entry' | 'item',
  move: CloseDayResult['moves'][number] | CloseDayResult['extra_moves'][number],
  input: Pick<CloseDayInput, 'answer' | 'planDay'>,
  ctx: ResolveContext,
  options: CloseDayResolveOptions,
): CloseDayPreviewMove {
  const needs: CloseDayNeed[] = [];
  let target: CloseDayTarget | null = null;
  if (move.action === 'move') {
    target = targetOf(isNoWhen(move.when) ? undefined : move.when, input, ctx, options);
    if (target.date === null) needs.push('date');
    else if (target.readings.length > 0) needs.push('reading');
  }
  let personMention: string | null = null;
  if (move.action === 'delegate') {
    personMention = mentionOf(move.person_mention, input.answer);
    if (personMention === null) needs.push('person');
  }
  return { handle, id, kind, action: move.action, target, personMention, needs };
}

/**
 * The empty `when` (`NO_WHEN`, whatever `role` the model wrote): no day was said. A wire with an empty `raw` but a
 * day in its fields is not this: `fromWire` refuses it, and the owner picks the day.
 */
function isNoWhen(wire: WhenSpecWire): boolean {
  return (Object.keys(NO_WHEN) as (keyof WhenSpecWire)[]).every(
    (key) => key === 'role' || JSON.stringify(wire[key]) === JSON.stringify(NO_WHEN[key]),
  );
}

/** The proclitics Egyptian Arabic writes onto a name: «لحسن», «وحسن», «بحسن», «للأستاذ». */
const PROCLITICS = ['', 'و', 'ل', 'ب', 'ف', 'ك', 'ال', 'لل', 'ول', 'وب', 'وال', 'بال', 'ولل'];
const MIN_NAME_LETTERS = 2;
const words = (text: string) =>
  normalizeArabic(text)
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter(Boolean);

/**
 * The name as the owner said it: whole words of the answer (a word may carry a proclitic, «أديها لحسن»), at least two
 * letters, and no digit in any script, link or contact detail (§7.3 rule 6).
 */
function mentionOf(mention: string, answer: string): string | null {
  const name = clean(mention);
  if (!name || hasUnsafeDetail(name) || numbersIn(name).length > 0) return null;
  const wanted = words(name);
  if (wanted.join('').length < MIN_NAME_LETTERS) return null;
  const said = words(answer);
  const matches = (at: number) =>
    wanted.every((word, index) => {
      const token = said[at + index];
      if (token === undefined) return false;
      return index === 0 ? PROCLITICS.some((prefix) => token === prefix + word) : token === word;
    });
  return said.some((_, at) => matches(at)) ? name : null;
}

/** A link or contact detail in the text as written or with every script's digits made Western (§7.3 rule 6). */
const hasUnsafeDetail = (text: string) =>
  findUnsafeSpans(text).length > 0 || findUnsafeSpans(toWesternDigits(text)).length > 0;

function targetOf(
  wire: unknown,
  input: Pick<CloseDayInput, 'answer' | 'planDay'>,
  ctx: ResolveContext,
  options: CloseDayResolveOptions,
): CloseDayTarget {
  const base: CloseDayTarget = {
    date: null,
    source: 'spoken',
    rule: null,
    readings: [],
    rolloverApplied: false,
    calendarUnconfirmed: null,
    issue: null,
  };
  const nextWorkday = () => {
    const day = postponeTarget(ctx, options.dayOff);
    // Closing an older plan (F5.3: at 01:00 under `midnight`, yesterday's): the next workday is still after it.
    return compareDates(day, input.planDay) > 0 ? day : null;
  };
  if (wire === undefined) {
    return {
      ...base,
      source: 'next_workday',
      date: isoDate(defaultTarget(input.planDay, ctx, options)),
    };
  }

  const parsed = fromWire(wire, input.answer);
  if (!parsed.ok) return { ...base, issue: 'invalid' };
  // A move sets the day the item is for: role `start`, whatever the model wrote.
  const spec: WhenSpec = { ...parsed.spec, role: 'start' };
  if (spec.recurrence !== null || spec.fuzzy !== null) return { ...base, issue: 'unsupported' };
  const result = resolveEgyptianExpression(spec, ctx, { text: input.answer });
  if (!result.ok)
    return { ...base, issue: result.reason === 'invalid' ? 'invalid' : 'unsupported' };

  const { resolution } = result;
  const values = resolution.ambiguity?.options.map(({ value }) => value) ?? [resolution.value];
  const days: LocalDate[] = [];
  for (const value of values) {
    // D-114: a bare «النهارده» said after midnight and before Fajr is the running user-day. The resolver gives its end
    // (the next Fajr instant), whose calendar date is already the next day; the day the owner means is the user-day.
    // With an offset («بعد يومين») the resolver already counts from the user-day and gives a day.
    const bareToday =
      resolution.rollover_applied &&
      spec.anchor === 'today' &&
      spec.offset === null &&
      value.kind === 'instant';
    const day = bareToday ? userDay(ctx).date : dayOf(value, ctx.zone);
    if (day === null) return { ...base, rule: resolution.rule, issue: 'unsupported' };
    days.push(day);
  }
  const [first] = days;
  if (first === undefined) return { ...base, rule: resolution.rule, issue: 'unsupported' };
  const info: CloseDayTarget = {
    ...base,
    rule: resolution.rule,
    rolloverApplied: resolution.rollover_applied,
    calendarUnconfirmed: resolution.calendar_unconfirmed ?? null,
  };
  // «بكرة» is the quick action «بكرة»: the next workday, so a day off after the plan's day is skipped (F5.3 Behavior 2.2).
  if (resolution.rule === 'R01' && spec.anchor === 'tomorrow' && spec.offset === null) {
    const day = nextWorkday();
    return day === null
      ? { ...info, issue: 'not_later' }
      : { ...info, source: 'next_workday', date: isoDate(day) };
  }
  const later = days.filter((day) => compareDates(day, input.planDay) > 0);
  if (later.length === 0) return { ...info, issue: 'not_later' };
  const [date] = later as [LocalDate, ...LocalDate[]];
  return {
    ...info,
    date: isoDate(date),
    readings: later.length > 1 ? later.map(isoDate) : [],
  };
}

/**
 * The day of a move with no day said (F5.3 Behavior 2.2 «بكرة», the bulk button): the next workday after the plan's
 * day, but never before the current user-day, and a workday either way. Closing Thursday's plan at 01:30 on Friday is
 * Friday under both rollover settings (with Friday off: Sunday); closing it on Saturday morning is Saturday.
 */
function defaultTarget(
  planDay: LocalDate,
  ctx: ResolveContext,
  options: CloseDayResolveOptions,
): LocalDate {
  const afterPlan = nextWorkdayAfter(planDay, ctx.work_week, options.dayOff);
  const today = userDay(ctx).date;
  if (compareDates(afterPlan, today) >= 0) return afterPlan;
  return isWorkday(today, ctx.work_week, options.dayOff)
    ? today
    : nextWorkdayAfter(today, ctx.work_week, options.dayOff);
}

/** The first day of a resolved value in the user's zone: an instant counts as its day, a range as its first day. */
function dayOf(value: ResolvedValue, zone: string): LocalDate | null {
  const day = (text: string) =>
    text.includes('T') ? localDateOf(new Date(text), zone) : parseIsoDate(text);
  switch (value.kind) {
    case 'date':
      return day(value.date);
    case 'instant':
      return day(value.at);
    case 'range':
      return day(value.start);
    case 'recurrence':
    case 'fuzzy':
      return null;
  }
}

interface Grounding {
  /** Numbers in the answer, the trusted titles and the preview's own counts. */
  numbers: Set<string>;
}

function groundingOf(
  input: Pick<CloseDayInput, 'answer' | 'entries' | 'openItems'>,
  moves: readonly CloseDayPreviewMove[],
  extraMoves: readonly CloseDayPreviewMove[],
): Grounding {
  const trusted = [
    input.answer,
    ...[...input.entries, ...input.openItems]
      .filter((thing) => isTrustedField(thing, 'title'))
      .map(({ title: text }) => text),
  ];
  const numbers = new Set(numbersIn(trusted.join('\n')));
  const all = [...moves, ...extraMoves];
  const counts = [
    all.length,
    input.entries.filter(({ status }) => status === 'done').length,
    ...(['done', 'move', 'drop', 'someday', 'delegate'] as const).map(
      (action) => all.filter((move) => move.action === action).length,
    ),
  ];
  for (const count of counts) numbers.add(String(count));
  return { numbers };
}

/**
 * 03-ai §6.4 numeric grounding for the summary and the insight: every number is in the owner's own input or a count of
 * the preview, and no link, phone, email or account number appears at all (§7.3 rule 6), in any spelling.
 */
function isGrounded(text: string, grounding: Grounding): boolean {
  if (!clean(text)) return false;
  if (hasUnsafeDetail(text)) return false;
  return numbersIn(text).every((number) => grounding.numbers.has(number));
}
