// SPDX-License-Identifier: AGPL-3.0-only
// Which open items a daily plan considers, and in what order (E5 F5.1 Behavior 2, T5.1-02). Selection and score are
// code, not the model: the top `CANDIDATE_LIMIT` go to `plan.daily`, the rest are counted in «مش داخلين النهارده», and
// the greedy planner (T5.1-05) and «خفّفها» drop the lowest score first. Pure: the caller reads the rows and passes
// `now`, so the same input gives the same list on the server and on a phone.
//
// Days are user-days (D-037, D-114): with `day_rollover = fajr` the hours before Fajr still belong to the day before,
// so a plan made at 02:00 is for the evening's day, and "due today" and "scheduled for today" follow it. Deadlines are
// read through `core/time/due.ts`, so overdue and the due day agree with the label the owner sees (F4.3).
//
// Energy is carried to the planner as it is and is not a score term: fitting energy to the time of day is the
// planner's job (F5.5, greedy.ts), not the ranking's. Prayer times enter only through the user-day.
import type { ItemPriority, ItemStatus, ItemType, ProjectStatus } from '../enums.js';
import { comparePriority } from '../items/priority.js';
import type { GroupSettings } from '../settings/groups.js';
import { describeDue, type DueContext, type DueFields } from '../time/due.js';
import { userDayAt } from '../time/relative.js';
import { daysBetween, isoDate, type LocalDate, parseIsoDate } from '../time/zone.js';

/** How many candidates go to `plan.daily` (Behavior 2). */
export const CANDIDATE_LIMIT = 60;

/** An item is a candidate when its deadline is at most this many user-days away (Behavior 2: "due within 7 days"). */
export const DUE_SOON_DAYS = 7;

/** The age at which the age term is full: a month-old task weighs as much as any older one. */
export const AGE_FULL_DAYS = 30;

/**
 * The weight of each score term. Every term is a number from 0 to 1, so the score runs from 0 to the sum, 100.
 * A deadline and the owner's priority lead; a goal and a task that keeps slipping come next; age, the theme of the day
 * (F6.3) and the workspace's open share of the week (F6.2) break near-ties.
 */
export const SCORE_WEIGHTS = {
  deadline: 35,
  priority: 25,
  goal: 12,
  postponed: 10,
  theme: 8,
  age: 5,
  capacity: 5,
} as const;

export type ScoreTerm = keyof typeof SCORE_WEIGHTS;

/** Why an item is a candidate; an item may have several, in this order. */
export type CandidateReason =
  'overdue' | 'due_soon' | 'scheduled' | 'priority' | 'carried_over' | 'weekly_goal' | 'delegation';

const REASON_ORDER: readonly CandidateReason[] = [
  'overdue',
  'due_soon',
  'scheduled',
  'priority',
  'carried_over',
  'weekly_goal',
  'delegation',
];

/** An open item as the planner reads it: the `items` row with what the caller joins to it. */
export interface CandidateItem extends DueFields {
  id: string;
  type: ItemType;
  status: ItemStatus | null;
  priority: ItemPriority | null;
  /** `YYYY-MM-DD`. */
  scheduled_for: string | null;
  /** An instant: ISO 8601 or a `Date`. */
  created_at: string | Date;
  deleted_at?: string | Date | null;
  workspace_id: string;
  goal_id: string | null;
  /** The status of the item's project; null without one. */
  project_status: ProjectStatus | null;
  /** `items.postponed_count`, kept from `item_postponements` (02 §2.4). */
  postponed_count: number;
  /** Yesterday's plan entry for it ended `outcome='moved'` (F5.3). */
  carried_over: boolean;
  /** A delegation follow-up on it is due today (F8.3). */
  delegation_due?: boolean;
}

/** The workspaces of the portfolio, as far as candidates care. */
export interface CandidateWorkspace {
  id: string;
  kind: 'business' | 'personal';
  archived: boolean;
}

/**
 * The planning settings that scoring reads. `readPlanningPrefs` of `core/planning/prefs.ts` (T5.1-01) gives them; only
 * the fields used here are named, so any reader of the group fits.
 */
export type CandidatePrefs = Pick<GroupSettings<'planning_prefs'>, 'postpone_threshold'>;

export interface CandidateInput {
  items: readonly CandidateItem[];
  workspaces: readonly CandidateWorkspace[];
  prefs: CandidatePrefs;
  /** `personal_only`: a weekend or holiday planned per `plan_weekends` (Behavior 1a): Personal workspaces only. */
  scope: 'all' | 'personal_only';
  /** The goals of the active weekly focus (F7.1). */
  weekly_goal_ids?: ReadonlySet<string>;
  /** The workspaces that the day's theme names (F6.3), any part of the day. */
  theme_workspace_ids?: ReadonlySet<string>;
  /**
   * The share of each workspace's budget for the week still open, 0 to 1 (F6.2 `capacity_budgets`). A workspace without
   * a budget is not listed and gets 0, which neither helps nor hurts it against another without one.
   */
  capacity_open?: ReadonlyMap<string, number>;
}

export interface ScoredCandidate {
  item: CandidateItem;
  reasons: CandidateReason[];
  /** 0 to 100. */
  score: number;
  /** Each term before its weight, 0 to 1: what "why is this here" explains. */
  terms: Record<ScoreTerm, number>;
  /** User-days from today to the due day: negative when overdue, null without a deadline. */
  due_in_days: number | null;
  overdue: boolean;
}

export interface CandidateSelection {
  /** The highest scores first, at most `CANDIDATE_LIMIT`. */
  candidates: ScoredCandidate[];
  /** Selected but past the limit, in the same order: «مش داخلين النهارده». */
  left_out: ScoredCandidate[];
}

const OPEN: ReadonlySet<ItemStatus> = new Set(['todo', 'in_progress', 'waiting']);

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/** A fixed number of decimals, so the order never depends on the last bit of a float sum. */
const round = (value: number) => Math.round(value * 1e6) / 1e6;

const asInstant = (value: string | Date) => (value instanceof Date ? value : new Date(value));

/**
 * The deadline term: 1 when overdue, 0.9 due today, then 0.1 less per day to 0.1 at `DUE_SOON_DAYS`, 0 beyond. A
 * `fuzzy` deadline («قريب») is never overdue and counts half (F4.3 Behavior 1).
 */
export function deadlineTerm(dueInDays: number | null, overdue: boolean, fuzzy: boolean): number {
  if (dueInDays === null) return 0;
  const full = overdue
    ? 1
    : dueInDays <= 0
      ? 0.9
      : dueInDays > DUE_SOON_DAYS
        ? 0
        : (DUE_SOON_DAYS + 1 - dueInDays) / 10;
  return fuzzy ? full / 2 : full;
}

/** 1 for priority 1, then a third less per step to 0 for priority 4; an unset priority sorts after 4 and scores 0. */
export function priorityTerm(priority: ItemPriority | null): number {
  return priority === null ? 0 : (4 - priority) / 3;
}

/** 1 for a goal of the weekly focus, 0.5 for any other goal, 0 without a goal (principle 4: "ليه؟"). */
export function goalTerm(goalId: string | null, weeklyGoalIds: ReadonlySet<string>): number {
  if (goalId === null) return 0;
  return weeklyGoalIds.has(goalId) ? 1 : 0.5;
}

/** Postponements against the owner's `postpone_threshold` (F5.4): full at the count that calls the police. */
export function postponedTerm(count: number, threshold: number): number {
  return clamp01(count / Math.max(1, threshold));
}

/** User-days since the item was created, full at `AGE_FULL_DAYS`. */
export function ageTerm(ageDays: number): number {
  return clamp01(ageDays / AGE_FULL_DAYS);
}

interface Deadline {
  due_in_days: number | null;
  overdue: boolean;
  fuzzy: boolean;
}

function deadlineOf(item: CandidateItem, today: LocalDate, ctx: DueContext): Deadline {
  const due = describeDue(item, ctx);
  if (!due) return { due_in_days: null, overdue: false, fuzzy: false };
  const day = parseIsoDate(due.date);
  if (!day) throw new RangeError(`Bad due day: ${due.date}`);
  return {
    due_in_days: daysBetween(today, day),
    overdue: due.kind === 'overdue',
    fuzzy: due.kind === 'fuzzy',
  };
}

function reasonsOf(
  item: CandidateItem,
  deadline: Deadline,
  today: string,
  weeklyGoalIds: ReadonlySet<string>,
): CandidateReason[] {
  const found = new Set<CandidateReason>();
  const dueSoon =
    deadline.due_in_days !== null && !deadline.overdue && deadline.due_in_days <= DUE_SOON_DAYS;
  if (item.status === 'waiting') {
    // Waiting on someone else: a candidate only when the follow-up is due (Behavior 2), that is its deadline is today or
    // past, or a delegation follow-up is due today.
    if (deadline.overdue) found.add('overdue');
    else if (deadline.due_in_days !== null && deadline.due_in_days <= 0) found.add('due_soon');
    if (item.delegation_due) found.add('delegation');
    return REASON_ORDER.filter((reason) => found.has(reason));
  }
  if (deadline.overdue) found.add('overdue');
  if (dueSoon) found.add('due_soon');
  if (item.scheduled_for !== null && item.scheduled_for <= today) found.add('scheduled');
  if (item.priority === 1 || item.priority === 2) found.add('priority');
  if (item.carried_over) found.add('carried_over');
  if (item.goal_id !== null && weeklyGoalIds.has(item.goal_id)) found.add('weekly_goal');
  if (item.delegation_due) found.add('delegation');
  return REASON_ORDER.filter((reason) => found.has(reason));
}

/** Highest score first; ties by priority, the nearer deadline, the older item, and last the id, so the order is total. */
export function compareCandidates(a: ScoredCandidate, b: ScoredCandidate): number {
  if (a.score !== b.score) return b.score - a.score;
  const priority = comparePriority(a.item.priority, b.item.priority);
  if (priority !== 0) return priority;
  const aDue = a.due_in_days ?? Number.POSITIVE_INFINITY;
  const bDue = b.due_in_days ?? Number.POSITIVE_INFINITY;
  if (aDue !== bDue) return aDue < bDue ? -1 : 1;
  const created = asInstant(a.item.created_at).getTime() - asInstant(b.item.created_at).getTime();
  if (created !== 0) return created;
  return a.item.id < b.item.id ? -1 : a.item.id > b.item.id ? 1 : 0;
}

/**
 * The candidates of the user-day running at `ctx.now` (Behavior 2). An item is one when it is an open task or
 * follow-up (`todo`, `in_progress`, or `waiting` with its follow-up due), not deleted, in a workspace that is not
 * archived (and Personal for `personal_only`), outside a paused or archived project, and at least one reason holds.
 * The list is sorted by `compareCandidates` and cut at `CANDIDATE_LIMIT`.
 */
export function selectCandidates(input: CandidateInput, ctx: DueContext): CandidateSelection {
  const weeklyGoalIds = input.weekly_goal_ids ?? new Set<string>();
  const themeIds = input.theme_workspace_ids ?? new Set<string>();
  const capacityOpen = input.capacity_open ?? new Map<string, number>();
  const workspaces = new Map(input.workspaces.map((workspace) => [workspace.id, workspace]));
  const todayDay = userDayAt(ctx.now, ctx).date;
  const today = isoDate(todayDay);

  const scored: ScoredCandidate[] = [];
  for (const item of input.items) {
    if (item.type !== 'task' && item.type !== 'follow_up') continue;
    if (item.status === null || !OPEN.has(item.status)) continue;
    if (item.deleted_at) continue;
    const workspace = workspaces.get(item.workspace_id);
    if (!workspace || workspace.archived) continue;
    if (input.scope === 'personal_only' && workspace.kind !== 'personal') continue;
    if (item.project_status === 'paused' || item.project_status === 'archived') continue;

    const deadline = deadlineOf(item, todayDay, ctx);
    const reasons = reasonsOf(item, deadline, today, weeklyGoalIds);
    if (reasons.length === 0) continue;

    const created = userDayAt(asInstant(item.created_at), ctx).date;
    const terms: Record<ScoreTerm, number> = {
      deadline: deadlineTerm(deadline.due_in_days, deadline.overdue, deadline.fuzzy),
      priority: priorityTerm(item.priority),
      goal: goalTerm(item.goal_id, weeklyGoalIds),
      postponed: postponedTerm(item.postponed_count, input.prefs.postpone_threshold),
      theme: themeIds.has(item.workspace_id) ? 1 : 0,
      age: ageTerm(Math.max(0, daysBetween(created, todayDay))),
      capacity: clamp01(capacityOpen.get(item.workspace_id) ?? 0),
    };
    const score = round(
      (Object.keys(SCORE_WEIGHTS) as ScoreTerm[]).reduce(
        (sum, term) => sum + SCORE_WEIGHTS[term] * terms[term],
        0,
      ),
    );
    scored.push({
      item,
      reasons,
      score,
      terms,
      due_in_days: deadline.due_in_days,
      overdue: deadline.overdue,
    });
  }

  scored.sort(compareCandidates);
  return {
    candidates: scored.slice(0, CANDIDATE_LIMIT),
    left_out: scored.slice(CANDIDATE_LIMIT),
  };
}
