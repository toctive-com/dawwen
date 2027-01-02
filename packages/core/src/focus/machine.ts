// SPDX-License-Identifier: AGPL-3.0-only
// The state machine of a focus session or timer (E5 F5.7, 02 §2.7, T5.7-02) and its clock: which step each state allows,
// the active stretches that become `time_entries`, and the auto-end rules of the F5.7 edge cases. Pure: the commands of
// `commands.ts` read the rows and the owner's day and hand them in, so the same answers come on a device and on the server.
import { CommandError } from '../commands/errors.js';
import type { FocusMode, FocusState } from '../enums.js';
import { type UserDayContext, userDayAt } from '../time/relative.js';
import { addDays, fromLocal } from '../time/zone.js';

/**
 * What the owner (or the server, for an auto-end) does to an open session. `move` ends it for a continuation on another
 * device (F5.7 Behavior 7); `extend` is «كمّل 15 دقيقة» of the end dialog (Behavior 6); `edit` changes the next step.
 */
export type FocusStep = 'pause' | 'resume' | 'stop' | 'move' | 'extend' | 'edit';

/**
 * The state after each step. A step to the state a session is in already (a second pause, a resume of a running
 * session) changes nothing, so that two devices doing the same offline agree. An ended session is final: every step on it
 * is refused.
 */
export const FOCUS_TRANSITIONS: Readonly<
  Record<FocusState, Readonly<Partial<Record<FocusStep, FocusState>>>>
> = {
  active: {
    pause: 'paused',
    resume: 'active',
    stop: 'ended',
    move: 'ended',
    extend: 'active',
    edit: 'active',
  },
  paused: {
    pause: 'paused',
    resume: 'active',
    stop: 'ended',
    move: 'ended',
    extend: 'paused',
    edit: 'paused',
  },
  ended: {},
};

/** The state after `step`, or `E_STATUS_TRANSITION` when the state does not allow it. */
export function focusTransition(state: FocusState, step: FocusStep): FocusState {
  const next = FOCUS_TRANSITIONS[state][step];
  if (!next) throw new CommandError('E_STATUS_TRANSITION', ['focus_sessions', 'state']);
  return next;
}

/** The columns of a session that its clock reads. Moments are ISO strings in UTC (§3.4.2). */
export interface FocusClock {
  mode: FocusMode;
  state: FocusState;
  started_at: string;
  planned_end_at: string | null;
  paused_at: string | null;
  paused_ms: number;
}

/** A span of work: a `time_entries` row to be. */
export interface Stretch {
  started_at: string;
  ended_at: string;
}

const ms = (moment: string) => Date.parse(moment);
const iso = (time: number) => new Date(time).toISOString();

/**
 * When the running stretch started: after the time the session already logged and the pauses before it. Every pause
 * closes the stretch before it as its own entry, so the start is `started_at + logged + paused`. `loggedMs` is the sum
 * of the session's own entries (not the replacements of later edits).
 */
export const stretchStart = (session: FocusClock, loggedMs: number): number =>
  ms(session.started_at) + loggedMs + session.paused_ms;

/**
 * The stretch that closes at `at` (a pause, a stop, a move), cut at `until` when the time is logged only up to there
 * (an auto-end). Null when there is none: the session is paused, or nothing of it is left after the cut.
 */
export function closingStretch(
  session: FocusClock,
  loggedMs: number,
  at: string,
  until: string = at,
): Stretch | null {
  if (session.state !== 'active') return null;
  const start = stretchStart(session, loggedMs);
  const end = Math.min(ms(at), ms(until));
  return end > start ? { started_at: iso(start), ended_at: iso(end) } : null;
}

/** `paused_ms` once the running pause ends at `at`. A clock behind `paused_at` adds nothing. */
export const pausedAfter = (session: FocusClock, at: string): number =>
  session.paused_at === null
    ? session.paused_ms
    : session.paused_ms + Math.max(0, ms(at) - ms(session.paused_at));

/** «كمّل N دقيقة»: the planned end moves N minutes past the later of the old one and now. Open-ended stays open. */
export function extendedEnd(session: FocusClock, at: string, minutes: number): string | null {
  if (session.planned_end_at === null) return null;
  return iso(Math.max(ms(session.planned_end_at), ms(at)) + minutes * 60_000);
}

/** The planned end of a session that starts at `at` for `minutes`, or null for an open-ended one. */
export const plannedEnd = (at: string, minutes: number | null): string | null =>
  minutes === null ? null : iso(ms(at) + minutes * 60_000);

/** How long past its planned end a session may run before it is auto-ended (F5.7 edge cases). */
export const FOCUS_OVERDUE_MS = 2 * 60 * 60_000;

/** The confidence of the time an auto-ended session logged (F5.7 edge cases). */
export const AUTO_END_CONFIDENCE = 0.5;

/** The instant the owner's day holding `instant` ends: the next Fajr with `day_rollover = fajr` (D-037), else midnight. */
export function userDayEnd(instant: Date, ctx: UserDayContext): Date {
  const next = addDays(userDayAt(instant, ctx).date, 1);
  return ctx.time_prefs.day_rollover === 'fajr'
    ? ctx.prayer_times(next).fajr
    : fromLocal({ ...next, hour: 0, minute: 0 }, ctx.zone).instant;
}

/** How a forgotten session ends: at `ended_at`, logging no later than it, with `confidence`. */
export interface AutoEnd {
  ended_at: string;
  confidence: number;
}

/**
 * Whether a focus session is forgotten at `at`, and how it ends (F5.7 edge cases):
 * - a session more than 2 h past the later of its planned end and the last interaction ends at that moment, and logs
 *   up to there;
 * - an open-ended one still running when the owner's day of the last interaction rolls over (`day_rollover`, default
 *   Fajr) ends at the last interaction, and logs up to there.
 * Both are `abandoned`, with the confidence of a guess. The end is never before the last interaction, so no entry the
 * session logged ends after it and its net time is never negative. A timer (`mode='timer'`) has the rules of F6.5
 * instead, and a session that ended has nothing to end. `lastInteraction` is the latest moment the owner touched the
 * session: the pause it is in, else the start of its running stretch.
 */
export function autoEndOf(
  session: FocusClock,
  at: string,
  lastInteraction: string,
  ctx: UserDayContext,
): AutoEnd | null {
  if (session.mode !== 'focus' || session.state === 'ended') return null;
  const last = Math.max(ms(lastInteraction), ms(session.started_at));
  if (session.planned_end_at !== null) {
    const end = Math.max(ms(session.planned_end_at), last);
    if (ms(at) - end <= FOCUS_OVERDUE_MS) return null;
    return { ended_at: iso(end), confidence: AUTO_END_CONFIDENCE };
  }
  if (ms(at) < userDayEnd(new Date(last), ctx).getTime()) return null;
  return { ended_at: iso(last), confidence: AUTO_END_CONFIDENCE };
}
