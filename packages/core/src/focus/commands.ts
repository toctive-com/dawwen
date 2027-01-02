// SPDX-License-Identifier: AGPL-3.0-only
// The commands of focus sessions (E5 F5.7) and manual timers (E6 F6.5): one running session per user in
// `focus_sessions`, and a `time_entries` row for every active stretch (02 §2.7, T5.7-02). All run offline (§3.4.1
// "timer.start/timer.stop, reconciled on the server"): the device shows the change at once, and the server runs them
// again against its state, where `timer.start` ends the open session of another device (`reconciled`, rule 4).
//
// Moments come from the command, never from the arguments: `issuedAt` (when the owner acted, as the device knew it, never
// after the server's clock) and the device from its credential. A session's clock never runs backwards: a pause, resume
// or move dated more than `FOCUS_STALE_MS` before the session's last transition (another device acted later, and synced
// first) is stale and changes nothing; within it (clocks of two devices), and for a stop or an edit, the step happens
// at that transition. Time logged never overlaps: a session never starts before the latest end among the owner's
// sessions.
//
// Lock order: the owner's settings first (they serialize the timer commands of one user, so the open-session index is
// never what refuses a start), then the sessions in id order, then the item of a note.
import { z } from 'zod';
import { type CommandContext, defineCommand } from '../commands/define.js';
import { CommandError } from '../commands/errors.js';
import type { Row } from '../commands/repo.js';
import { type FocusMode, type FocusState, focusModeSchema } from '../enums.js';
import { deterministicId, idSchema } from '../ids.js';
import { readSettings } from '../settings/groups.js';
import { CAIRO, prayerTimesAt } from '../time/prayer.js';
import type { UserDayContext } from '../time/relative.js';
import { DEFAULT_ZONE, isZone } from '../time/zone.js';
import {
  type AutoEnd,
  autoEndOf,
  closingStretch,
  extendedEnd,
  type FocusClock,
  type FocusStep,
  focusTransition,
  pausedAfter,
  plannedEnd,
  type Stretch,
  stretchStart,
} from './machine.js';
import { FOCUS_NEXT_STEP_MAX, TIME_ENTRY_NOTE_MAX } from './row.js';

/**
 * How far before a session's last transition a pause, resume or move may be dated and still happen (at that
 * transition): the skew of two devices' clocks. Older, it is stale.
 */
export const FOCUS_STALE_MS = 2 * 60_000;

/** The longest session that can be planned, in minutes: presets are 25, 50 and 90 (F5.7 Behavior 1). */
export const FOCUS_MINUTES_MAX = 12 * 60;
/** The most «كمّل» can add at once, in minutes. */
export const FOCUS_EXTEND_MAX = 4 * 60;

// `user_id` is the Repo's: it fills the session's user (`OWNED_TABLES`).
const SESSION_COLUMNS = [
  'item_id',
  'workspace_id',
  'device_id',
  'mode',
  'started_at',
  'planned_end_at',
  'ended_at',
  'paused_ms',
  'paused_at',
  'state',
  'outcome',
  'next_step',
  'continued_from_id',
] as const;

const ENTRY_COLUMNS = [
  'workspace_id',
  'item_id',
  'focus_session_id',
  'started_at',
  'ended_at',
  'source',
  'confidence',
  'note',
] as const;

const TOUCHES = { focus_sessions: SESSION_COLUMNS, time_entries: ENTRY_COLUMNS } as const;

const nextStepSchema = z.string().trim().min(1).max(FOCUS_NEXT_STEP_MAX);
const minutesSchema = z.int().min(1).max(FOCUS_MINUTES_MAX);

type Context = CommandContext<typeof TOUCHES>;

const text = (value: unknown): string | null => (typeof value === 'string' ? value : null);
const ms = (moment: string) => Date.parse(moment);
const iso = (time: number) => new Date(time).toISOString();

/**
 * A timer step needs the device that runs it: it is named on the session (F5.7 Behavior 7). A run with no device (a
 * server-side caller that passed none) is refused like a missing argument.
 */
function deviceOf(context: Context): string {
  if (context.deviceId === undefined) throw new CommandError('E_INVALID_ARGS', ['device_id']);
  return context.deviceId;
}

/**
 * The owner's day (zone, rollover, Fajr), from `user_settings`, whose row is locked: every timer command takes it
 * first, so that two of one user wait for each other.
 */
async function ownerDayOf(context: Context): Promise<UserDayContext> {
  const [found] = await context.find('user_settings', { user_id: context.session.userId });
  const id = found?.['id'];
  const row = (typeof id === 'string' ? await context.lock('user_settings', id) : found) ?? {};
  const zone = text(row['timezone']);
  const lat = row['location_lat'];
  const lng = row['location_lng'];
  const place =
    typeof lat === 'number' && typeof lng === 'number' ? { latitude: lat, longitude: lng } : CAIRO;
  const timePrefs = readSettings('time_prefs', row['time_prefs']);
  return {
    zone: zone !== null && isZone(zone) ? zone : DEFAULT_ZONE,
    time_prefs: timePrefs,
    prayer_times: prayerTimesAt(place, timePrefs.prayer_method),
  };
}

const clockOf = (row: Row): FocusClock => ({
  mode: row['mode'] as FocusMode,
  state: row['state'] as FocusState,
  started_at: row['started_at'] as string,
  planned_end_at: text(row['planned_end_at']),
  paused_at: text(row['paused_at']),
  paused_ms: Number(row['paused_ms'] ?? 0),
});

/** The time the session logged in its own stretches; later replacements (F6.5 edits) do not move its clock. */
async function loggedOf(context: Context, sessionId: string): Promise<number> {
  const rows = await context.find('time_entries', {
    focus_session_id: sessionId,
    voids_entry_id: null,
  });
  return rows.reduce(
    (sum, row) => sum + ms(row['ended_at'] as string) - ms(row['started_at'] as string),
    0,
  );
}

/** A session with what its clock needs. `at` is the moment of this step: `issuedAt`, never before the session's clock. */
interface Open {
  id: string;
  row: Row;
  clock: FocusClock;
  logged: number;
  at: string;
}

async function openOf(context: Context, row: Row): Promise<Open> {
  const id = row['id'] as string;
  const clock = clockOf(row);
  const logged = await loggedOf(context, id);
  const floor =
    clock.state === 'paused' && clock.paused_at !== null
      ? ms(clock.paused_at)
      : stretchStart(clock, logged);
  return { id, row, clock, logged, at: iso(Math.max(ms(context.issuedAt), floor)) };
}

/**
 * Inserts the stretch of a session (`row`: its item, workspace and mode) as a time entry. Its id is the session's and
 * the stretch's start, so a device and the server agree.
 */
async function logStretch(
  context: Context,
  id: string,
  row: Row,
  stretch: Stretch | null,
  extra: { confidence?: number; note?: string | null } = {},
): Promise<void> {
  if (!stretch) return;
  await context.insert('time_entries', {
    id: deterministicId(context.session.tenantId, 'time_entries', id, stretch.started_at),
    workspace_id: row['workspace_id'],
    item_id: text(row['item_id']),
    focus_session_id: id,
    started_at: stretch.started_at,
    ended_at: stretch.ended_at,
    // A timer is logged by hand (F6.5 Behavior 1); a focus session is its own source.
    source: row['mode'] === 'timer' ? 'manual' : 'focus',
    confidence: extra.confidence ?? 1,
    note: extra.note ?? null,
  });
}

/**
 * The latest moment the owner touched a session, which is also its last transition: the pause it is in, else the start
 * of its running stretch (the last resume, or the start). Moments of the owner's steps, not `updated_at`, which is when
 * the server received one.
 */
const lastInteractionOf = ({ clock, logged }: Open): string =>
  clock.state === 'paused' && clock.paused_at !== null
    ? clock.paused_at
    : iso(stretchStart(clock, logged));

/**
 * Ends a session at `ended_at`, never before its last interaction (so no entry of it ends later and its net time is
 * never negative): logs its running stretch up to there and closes it. `outcome` null: it ended because another one
 * started or it moved to another device.
 */
async function endSession(
  context: Context,
  open: Open,
  ended_at: string,
  outcome: 'done' | 'partial' | 'abandoned' | null,
  entry: { confidence?: number; note?: string | null } = {},
): Promise<void> {
  const end = iso(Math.max(ms(ended_at), ms(lastInteractionOf(open))));
  const stretch = closingStretch(open.clock, open.logged, open.at, end);
  await logStretch(context, open.id, open.row, stretch, entry);
  await context.update('focus_sessions', open.id, {
    state: 'ended',
    ended_at: end,
    outcome,
    paused_ms: open.clock.state === 'paused' ? pausedAfter(open.clock, end) : open.clock.paused_ms,
    paused_at: null,
  });
}

/** Ends a forgotten session as `abandoned` (`autoEndOf`), logging only up to its auto-end with the confidence of a guess. */
async function autoEnd(context: Context, open: Open, auto: AutoEnd): Promise<void> {
  await endSession(context, open, auto.ended_at, 'abandoned', { confidence: auto.confidence });
  context.reconcile();
}

/**
 * The steps that are ordered by time: one older than the session's last transition is stale. A stop is not among
 * them: it is the owner's end of the session, with an outcome and a note, and is never dropped.
 */
const ORDERED: ReadonlySet<FocusStep> = new Set(['pause', 'resume', 'move']);

/**
 * The session of the owner for a step, locked after the owner's settings. Another user's is as unknown as a missing one.
 * Null, with the run `reconciled`, when the step changes nothing: it found the session forgotten and auto-ended it, or
 * it is a pause, resume or move older than the session's last transition by more than `FOCUS_STALE_MS` (a pause issued
 * offline before a resume of another device that synced first). A stop is the owner's own end, so a forgotten session
 * still ends by it: `overdue` is the auto-end it came after, where it ends, with the confidence of a guess.
 */
async function sessionFor(
  context: Context,
  id: string,
  step: FocusStep,
): Promise<{ open: Open; next: FocusState; overdue: AutoEnd | null } | null> {
  const day = await ownerDayOf(context);
  const row = await context.lock('focus_sessions', id);
  if (!row || row['user_id'] !== context.session.userId) {
    throw new CommandError('E_NOT_FOUND', ['focus_sessions']);
  }
  const next = focusTransition(row['state'] as FocusState, step);
  const open = await openOf(context, row);
  const last = lastInteractionOf(open);
  const auto = autoEndOf(open.clock, open.at, last, day);
  if (auto && step !== 'stop') {
    await autoEnd(context, open, auto);
    return null;
  }
  if (ORDERED.has(step) && ms(context.issuedAt) < ms(last) - FOCUS_STALE_MS) {
    context.reconcile();
    return null;
  }
  return { open, next, overdue: auto };
}

/**
 * The latest end among the owner's ended sessions, or null: no session starts before it, so the time they log never
 * overlaps (a stop synced before an older offline start, or a start ended at once by a later one). The Repo compares
 * by equality only, so this reads the owner's ended sessions (on the server by the partial index
 * `focus_sessions_tenant_id_user_id_ended_at_idx`); ended sessions are final, so they are not locked.
 */
async function lastEndOf(context: Context): Promise<number | null> {
  const ended = await context.find('focus_sessions', {
    user_id: context.session.userId,
    state: 'ended',
  });
  return ended.reduce<number | null>((latest, row) => {
    const end = ms(row['ended_at'] as string);
    return latest === null || end > latest ? end : latest;
  }, null);
}

/** The open sessions of the owner, locked in id order. The partial unique index keeps it to one; a list costs nothing. */
async function openSessions(context: Context): Promise<Row[]> {
  const found = [
    ...(await context.find('focus_sessions', { user_id: context.session.userId, state: 'active' })),
    ...(await context.find('focus_sessions', { user_id: context.session.userId, state: 'paused' })),
  ];
  const ids = found.map((row) => row['id'] as string).sort();
  const locked: Row[] = [];
  for (const id of ids) {
    const row = await context.lock('focus_sessions', id);
    if (row && row['state'] !== 'ended') locked.push(row);
  }
  return locked;
}

/**
 * Where a new session logs its time: the workspace of its live item, else the live workspace of a timer on no item. A
 * deleted one is gone for commands (F4.2 edge cases).
 */
async function workspaceOf(
  context: Context,
  itemId: string | undefined,
  workspaceId: string | undefined,
): Promise<string> {
  const [table, id, field] =
    itemId === undefined
      ? (['workspaces', workspaceId, 'workspace_id'] as const)
      : (['items', itemId, 'item_id'] as const);
  const row = id === undefined ? undefined : await context.get(table, id);
  if (!row || row['deleted_at'] !== null) throw new CommandError('E_NOT_FOUND', [field]);
  return table === 'items' ? (row['workspace_id'] as string) : (id as string);
}

/**
 * Starts a focus session (`mode='focus'`, F5.7 Behavior 1) or a timer (`mode='timer'`, F6.5 Behavior 2) on an item, or
 * a timer on a workspace. `minutes` null: open-ended. One open session per user (§2.7): an open one ends first, at the
 * new start, with its stretch logged in the same action group. When the open one started after this command was issued
 * (two devices offline), the later one keeps running and the new session is logged up to its start (F6.5 Behavior 6). The new
 * start is never before the latest end among the owner's sessions, so no time is logged twice; a span left empty logs
 * nothing. Ending the session of another device, starting one that already ended, or moving the start is `reconciled`.
 */
export const startTimer = defineCommand({
  name: 'timer.start',
  v: 1,
  clientCallable: true,
  args: z
    .strictObject({
      id: idSchema,
      mode: focusModeSchema,
      item_id: idSchema.optional(),
      /** Only without an item: a timer on a workspace. An item's session logs to the item's workspace. */
      workspace_id: idSchema.optional(),
      minutes: minutesSchema.nullable(),
      next_step: nextStepSchema.optional(),
    })
    .refine((args) => (args.item_id === undefined) !== (args.workspace_id === undefined), {
      path: ['workspace_id'],
      message: 'Either an item or a workspace',
    }),
  touches: TOUCHES,
  run: async (context, { id, mode, item_id, workspace_id, minutes, next_step }) => {
    const device = deviceOf(context);
    const day = await ownerDayOf(context);
    const workspace = await workspaceOf(context, item_id, workspace_id);
    const issued = ms(context.issuedAt);
    // Never before the latest end: a stop, or a later start, synced before this older one.
    let start = Math.max(issued, (await lastEndOf(context)) ?? issued);
    if (start > issued) context.reconcile();
    // The later start keeps running (F6.5 Behavior 6): ours ends where the open one began.
    let endsAt: number | null = null;
    for (const row of await openSessions(context)) {
      const open = await openOf(context, row);
      if (row['device_id'] !== device) context.reconcile();
      const auto = autoEndOf(open.clock, open.at, lastInteractionOf(open), day);
      if (auto) {
        await autoEnd(context, open, auto);
        start = Math.max(start, ms(auto.ended_at));
        continue;
      }
      // Started after this command was issued: the later one, which keeps running.
      const begins = ms(open.clock.started_at);
      if (begins > issued) {
        endsAt = begins;
        context.reconcile();
        continue;
      }
      // Never before the open session's own clock: ours starts where it stops.
      start = Math.max(start, ms(open.at));
      await endSession(context, { ...open, at: iso(start) }, iso(start), null);
    }
    const at = iso(start);
    const session = {
      item_id: item_id ?? null,
      workspace_id: workspace,
      device_id: device,
      mode,
      started_at: at,
      planned_end_at: plannedEnd(at, minutes),
      next_step: next_step ?? null,
    };
    if (endsAt === null) {
      await context.insert('focus_sessions', { id, ...session, state: 'active' });
      return;
    }
    // Started and ended at once: logged from its start to the later session's start, if anything is left between.
    const ended_at = iso(Math.max(endsAt, start));
    await context.insert('focus_sessions', {
      id,
      ...session,
      state: 'ended',
      ended_at,
      outcome: null,
    });
    if (endsAt > start) await logStretch(context, id, session, { started_at: at, ended_at });
  },
});

const idOnly = z.strictObject({ id: idSchema });

/** Pauses a running session (prayer, F5.7 Behavior 5): its stretch so far becomes a time entry. A second pause is none. */
export const pauseTimer = defineCommand({
  name: 'timer.pause',
  v: 1,
  clientCallable: true,
  args: idOnly,
  touches: TOUCHES,
  run: async (context, { id }) => {
    const found = await sessionFor(context, id, 'pause');
    if (!found || found.open.clock.state === 'paused') return;
    const { open } = found;
    await logStretch(context, id, open.row, closingStretch(open.clock, open.logged, open.at));
    await context.update('focus_sessions', id, { state: 'paused', paused_at: open.at });
  },
});

/** Resumes a paused session: the pause is added to `paused_ms` and left out of the logged time (F5.7 AC 2). */
export const resumeTimer = defineCommand({
  name: 'timer.resume',
  v: 1,
  clientCallable: true,
  args: idOnly,
  touches: TOUCHES,
  run: async (context, { id }) => {
    const found = await sessionFor(context, id, 'resume');
    if (!found || found.open.clock.state === 'active') return;
    const { open } = found;
    await context.update('focus_sessions', id, {
      state: 'active',
      paused_ms: pausedAfter(open.clock, open.at),
      paused_at: null,
    });
  },
});

/**
 * Ends a session from the end dialog (F5.7 Behavior 6): `done` (خلصت) or `partial` (وقف). Its last stretch becomes a time
 * entry. `note` («وقفت عند…») is appended to the item's body, or kept on the entry of a timer on a workspace. Completing
 * the item is `items.complete`, sent with it by the screen, so that its own undo and its effects stay as they are. A
 * stop dated before the session's last transition (a resume of another device that synced first) still ends it, at
 * that transition, with the outcome and note given: `reconciled`, since the time it closes is not the device's. A stop
 * that comes after the auto-end's grace is still the owner's too: the session ends where the auto-end would have ended
 * it (the later of the planned end and the last interaction), with the outcome and note given, and the time logged
 * has the confidence of a guess.
 */
export const stopTimer = defineCommand({
  name: 'timer.stop',
  v: 1,
  clientCallable: true,
  args: z.strictObject({
    id: idSchema,
    outcome: z.enum(['done', 'partial']),
    note: z.string().trim().min(1).max(TIME_ENTRY_NOTE_MAX).optional(),
  }),
  touches: { ...TOUCHES, items: ['body'] },
  run: async (context, { id, outcome, note }) => {
    const found = await sessionFor(context, id, 'stop');
    if (!found) return;
    const { open, overdue } = found;
    if (ms(context.issuedAt) < ms(open.at)) context.reconcile();
    const itemId = text(open.row['item_id']);
    await endSession(context, open, overdue?.ended_at ?? open.at, outcome, {
      note: itemId === null ? (note ?? null) : null,
      ...(overdue ? { confidence: overdue.confidence } : {}),
    });
    if (note === undefined || itemId === null) return;
    const item = await context.lock('items', itemId);
    if (!item || item['deleted_at'] !== null) return;
    const body = text(item['body']);
    await context.update('items', itemId, { body: body ? `${body}\n\n${note}` : note });
  },
});

/**
 * Moves the session to this device (F5.7 Behavior 7, «أكمله هنا؟»): the session ends, and `new_id` continues it here
 * with the same item, workspace, planned end and next step, linked by `continued_from_id`.
 */
export const continueTimer = defineCommand({
  name: 'timer.continue',
  v: 1,
  clientCallable: true,
  args: z
    .strictObject({ id: idSchema, new_id: idSchema })
    .refine((args) => args.id !== args.new_id, { path: ['new_id'] }),
  touches: TOUCHES,
  run: async (context, { id, new_id }) => {
    const device = deviceOf(context);
    const found = await sessionFor(context, id, 'move');
    if (!found) return;
    const { open } = found;
    await endSession(context, open, open.at, null);
    const planned = text(open.row['planned_end_at']);
    await context.insert('focus_sessions', {
      id: new_id,
      item_id: text(open.row['item_id']),
      workspace_id: open.row['workspace_id'],
      device_id: device,
      mode: open.clock.mode,
      started_at: open.at,
      planned_end_at: planned !== null && ms(planned) > ms(open.at) ? planned : null,
      next_step: text(open.row['next_step']),
      continued_from_id: id,
      state: 'active',
    });
  },
});

/** «كمّل 15 دقيقة» (F5.7 Behavior 6): the planned end moves past now. An open-ended session stays open. */
export const extendTimer = defineCommand({
  name: 'timer.extend',
  v: 1,
  clientCallable: true,
  args: z.strictObject({ id: idSchema, minutes: z.int().min(1).max(FOCUS_EXTEND_MAX) }),
  touches: TOUCHES,
  run: async (context, { id, minutes }) => {
    const found = await sessionFor(context, id, 'extend');
    if (!found) return;
    const planned = extendedEnd(found.open.clock, found.open.at, minutes);
    if (planned !== null) await context.update('focus_sessions', id, { planned_end_at: planned });
  },
});

/** The editable "next step" line of the focus screen (F5.7 Behavior 2); null clears it. */
export const setTimerNextStep = defineCommand({
  name: 'timer.setNextStep',
  v: 1,
  clientCallable: true,
  args: z.strictObject({ id: idSchema, next_step: nextStepSchema.nullable() }),
  touches: TOUCHES,
  run: async (context, { id, next_step }) => {
    const found = await sessionFor(context, id, 'edit');
    if (found) await context.update('focus_sessions', id, { next_step });
  },
});

/**
 * Applies the auto-end rules to a session (F5.7 edge cases): the app sends it when it opens with a session running.
 * Nothing happens when the session is not forgotten, or has ended meanwhile.
 */
export const expireTimer = defineCommand({
  name: 'timer.expire',
  v: 1,
  clientCallable: true,
  args: idOnly,
  touches: TOUCHES,
  run: async (context, { id }) => {
    const day = await ownerDayOf(context);
    const row = await context.lock('focus_sessions', id);
    if (!row || row['user_id'] !== context.session.userId) {
      throw new CommandError('E_NOT_FOUND', ['focus_sessions']);
    }
    if (row['state'] === 'ended') return;
    const open = await openOf(context, row);
    const auto = autoEndOf(open.clock, open.at, lastInteractionOf(open), day);
    if (auto) {
      await endSession(context, open, auto.ended_at, 'abandoned', { confidence: auto.confidence });
    }
  },
});

export const FOCUS_COMMANDS = [
  startTimer,
  pauseTimer,
  resumeTimer,
  stopTimer,
  continueTimer,
  extendTimer,
  setTimerNextStep,
  expireTimer,
] as const;
