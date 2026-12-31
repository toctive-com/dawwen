// SPDX-License-Identifier: AGPL-3.0-only
// The reminder commands (E4 F4.3 Behaviors 4 and 7, T4.3-03): create, update, snooze and cancel, and the two that undo
// a snooze and a cancel. All run offline (02 §3.4.1 "Reminders"): a notification's Snooze button works without a
// network (T4.3-07). Only the server fires (`status='fired'`, T4.3-05); a device never names `status` in arguments
// (registry.ts `serverOwned`), these commands set it from their own logic.
//
// `fire_at` is evaluated here, from the rule, the item's due and the owner's zone (`rules.ts`), and again by
// `recomputeReminders` when the due, the zone, the place or `brief_time` change.
import { z } from 'zod';
import {
  type AnyCommand,
  type Change,
  type CommandContext,
  defineCommand,
  type Inverse,
} from '../commands/define.js';
import { CommandError } from '../commands/errors.js';
import type { Json, Row } from '../commands/repo.js';
import {
  type DuePrecision,
  notifyChannelSchema,
  type Prayer,
  prayerSchema,
  type ReminderRule,
  reminderRuleSchema,
  type ReminderStatus,
} from '../enums.js';
import { idSchema } from '../ids.js';
import { instantSchema } from '../instant.js';
import { reminderRuleHolds } from '../reminders.js';
import { readSettings } from '../settings/groups.js';
import { MAX_ANCHOR_OFFSET_MIN } from '../time/anchor.js';
import { CAIRO, prayerTimesAt } from '../time/prayer.js';
import { DEFAULT_ZONE, isZone, type LocalDate } from '../time/zone.js';
import {
  anchorDayOf,
  evaluateReminder,
  MAX_REMINDER_LEAD_MIN,
  recomputeFireAt,
  type ReminderClock,
  type ReminderItem,
  type ReminderRow,
  type SnoozeClock,
} from './rules.js';

/** Called only when a change is undone, so it may name a command defined further down. */
const inverse = ({ name, v }: AnyCommand, args: Json): Inverse => ({ name, v, args });

/** The owner's channels for this reminder; empty: those of the delivery policy (Behavior 6). */
const channelPrefSchema = z
  .array(notifyChannelSchema)
  .max(notifyChannelSchema.options.length)
  .refine((channels) => new Set(channels).size === channels.length);

/** Minutes: before the due (`relative_to_due`, ≥ 0) or from the adhan (`prayer_anchor`, negative before it). */
const offsetSchema = z.int().min(-MAX_ANCHOR_OFFSET_MIN).max(MAX_REMINDER_LEAD_MIN);

/** The columns of a rule, as arguments carry them. */
interface TimingArgs {
  rule: ReminderRule;
  offset_min?: number | null | undefined;
  anchor?: Prayer | null | undefined;
  fire_at?: string | null | undefined;
}

/** The CHECK of `reminders` (`reminderRuleHolds`), the anchor's range, and a time for an `absolute` one. */
function timingHolds({ rule, offset_min = null, anchor = null, fire_at = null }: TimingArgs) {
  if (!reminderRuleHolds({ rule, offset_min, anchor })) return false;
  if (rule === 'absolute') return fire_at !== null;
  if (rule === 'prayer_anchor') return Math.abs(offset_min ?? 0) <= MAX_ANCHOR_OFFSET_MIN;
  return true;
}

const timingFields = {
  rule: reminderRuleSchema,
  offset_min: offsetSchema.nullable().optional(),
  anchor: prayerSchema.nullable().optional(),
  /**
   * `absolute`: when it fires. `prayer_anchor`: a moment of the anchor's day (`anchorDayOf`); missing, the item's due
   * day, else the next anchor. `relative_to_due`: ignored, the due decides.
   */
  fire_at: instantSchema.nullable().optional(),
};

const REMINDER_COLUMNS = [
  'item_id',
  'fire_at',
  'rule',
  'offset_min',
  'anchor',
  'channel_pref',
  'status',
  'snoozed_until',
] as const;

/** The tables a command that recomputes reminders writes (`recomputeReminders`). */
export const RECOMPUTE_TOUCHES = { reminders: ['fire_at', 'status'] } as const;

type ReadContext = Pick<CommandContext, 'session' | 'find' | 'lock' | 'get'>;

/**
 * What the evaluation needs of the owner, from `user_settings`: the zone, `brief_time`, the place of the prayer times
 * (Cairo without one, D-042) and the work days. `lock` holds the row for a command that bases a reminder on it, so a
 * zone change waits until the reminder exists and then recomputes it too. Lock order: settings before items.
 */
export async function reminderClockOf(context: ReadContext, lock = false): Promise<SnoozeClock> {
  const [found] = await context.find('user_settings', { user_id: context.session.userId });
  const id = found?.['id'];
  const row =
    (lock && typeof id === 'string' ? await context.lock('user_settings', id) : found) ?? {};
  const zone =
    typeof row['timezone'] === 'string' && isZone(row['timezone']) ? row['timezone'] : DEFAULT_ZONE;
  const { latitude, longitude } = CAIRO;
  const lat = row['location_lat'];
  const lng = row['location_lng'];
  const place =
    typeof lat === 'number' && typeof lng === 'number'
      ? { latitude: lat, longitude: lng }
      : { latitude, longitude };
  const timePrefs = readSettings('time_prefs', row['time_prefs']);
  return {
    zone,
    brief_time: readSettings('planning_prefs', row['planning_prefs']).brief_time,
    prayerTimes: prayerTimesAt(place, timePrefs.prayer_method),
    work_days: timePrefs.work_days,
  };
}

const itemOf = (row: Row): ReminderItem => ({
  due_at: (row['due_at'] as string | null) ?? null,
  due_date: (row['due_date'] as string | null) ?? null,
  due_precision: (row['due_precision'] as DuePrecision | null) ?? null,
});

/** A live item, locked: a reminder on a deleted one is gone for commands (F4.2 edge cases). */
async function liveItem(context: CommandContext, id: string): Promise<ReminderItem> {
  const row = await context.lock('items', id);
  if (!row || row['deleted_at'] !== null) throw new CommandError('E_NOT_FOUND', ['item_id']);
  return itemOf(row);
}

const rowOf = (row: Row): ReminderRow => ({
  rule: row['rule'] as ReminderRule,
  offset_min: (row['offset_min'] as number | null) ?? null,
  anchor: (row['anchor'] as Prayer | null) ?? null,
  fire_at: row['fire_at'] as string,
  status: row['status'] as ReminderStatus,
  snoozed_until: (row['snoozed_until'] as string | null) ?? null,
});

/** A reminder, locked for the rest of the command. */
async function reminderRow(context: CommandContext, id: string): Promise<ReminderRow & Row> {
  const row = await context.lock('reminders', id);
  if (!row) throw new CommandError('E_NOT_FOUND', ['reminders']);
  return { ...row, ...rowOf(row) };
}

function fireAtOf(
  timing: Parameters<typeof evaluateReminder>[0],
  item: ReminderItem,
  clock: ReminderClock,
  now: string,
): string {
  const fire = evaluateReminder(timing, item, clock, new Date(now));
  // `relative_to_due` on an item without a due: there is nothing to be before (F2.9 asks instead, F2.3 Behavior 6).
  if (!fire.ok) throw new CommandError('E_REMINDER_NO_DUE', ['item_id']);
  return fire.fire_at.toISOString();
}

export const createReminder = defineCommand({
  name: 'reminder.create',
  v: 1,
  clientCallable: true,
  args: z
    .strictObject({
      /** Made by the device, so the server makes the same row (§3.4). */
      id: idSchema,
      item_id: idSchema,
      ...timingFields,
      channel_pref: channelPrefSchema.optional(),
    })
    .refine(timingHolds, { path: ['rule'] }),
  touches: { reminders: REMINDER_COLUMNS },
  run: async (context, { id, item_id, channel_pref = [], ...timing }) => {
    const clock = await reminderClockOf(context, true);
    const item = await liveItem(context, item_id);
    const offset_min = timing.offset_min ?? null;
    const anchor = timing.anchor ?? null;
    const fire_at = fireAtOf({ ...timing, offset_min, anchor }, item, clock, context.now);
    // A second run of the same create (another device, a replay) is `E_ALREADY_EXISTS`: one reminder per id.
    await context.insert('reminders', {
      id,
      item_id,
      rule: timing.rule,
      offset_min,
      anchor,
      fire_at,
      channel_pref,
      status: 'scheduled',
      snoozed_until: null,
    });
  },
  invert: ({ entity_id }): Inverse => inverse(cancelReminder, { id: entity_id }),
});

/**
 * Only in the inverse of a change that took a fired reminder out of `fired` (a snooze from the notification, an edit
 * of its time): the undo puts it back to `fired`, not to `scheduled` with a time that has passed, which the worker
 * would fire again. Not named `status`, which devices never send (§2.13); it can only make a reminder wait for
 * nothing, as `reminder.cancel` can.
 */
const undoFiredSchema = z.literal(true).optional();

const UPDATE_COLUMNS = ['rule', 'offset_min', 'anchor', 'fire_at', 'channel_pref'] as const;

export const updateReminder = defineCommand({
  name: 'reminder.update',
  v: 1,
  clientCallable: true,
  args: z.strictObject({
    id: idSchema,
    /** The rule columns to change; the others stay. `fire_at` as in `reminder.create`. */
    patch: z
      .strictObject({
        rule: reminderRuleSchema.optional(),
        offset_min: timingFields.offset_min,
        anchor: timingFields.anchor,
        fire_at: timingFields.fire_at,
        channel_pref: channelPrefSchema.optional(),
      })
      .refine((patch) => Object.keys(patch).length > 0),
    undo_fired: undoFiredSchema,
  }),
  touches: { reminders: [...UPDATE_COLUMNS, 'status'] },
  run: async (context, { id, patch, undo_fired }) => {
    const clock = await reminderClockOf(context, true);
    // Read once to find the item, which is locked before the reminder (lock order: items, then their rows).
    const known = await context.get('reminders', id);
    if (!known) throw new CommandError('E_NOT_FOUND', ['reminders']);
    const item = await liveItem(context, known['item_id'] as string);
    const row = await reminderRow(context, id);
    const timing = {
      rule: patch.rule ?? row.rule,
      offset_min: patch.offset_min === undefined ? row.offset_min : patch.offset_min,
      anchor: patch.anchor === undefined ? row.anchor : patch.anchor,
      fire_at: patch.fire_at === undefined ? row.fire_at : patch.fire_at,
    };
    if (!timingHolds(timing)) throw new CommandError('E_INVALID_ARGS', ['patch.rule']);
    // A prayer anchor stays on its day when only its prayer or offset changes.
    const on: LocalDate | undefined =
      patch.fire_at === undefined && row.rule === 'prayer_anchor'
        ? anchorDayOf(new Date(row.fire_at), row.offset_min ?? 0, clock.zone)
        : undefined;
    const fire_at = fireAtOf({ ...timing, on }, item, clock, context.now);
    await context.update('reminders', id, {
      rule: timing.rule,
      offset_min: timing.offset_min,
      anchor: timing.anchor,
      fire_at,
      ...(patch.channel_pref ? { channel_pref: patch.channel_pref } : {}),
      // A new time arms a reminder that fired. Its old time, given back by an undo, does not fire again: the
      // notification of that firing exists (`reminderDedupeKey`).
      ...(row.status === 'fired' && fire_at !== row.fire_at ? { status: 'scheduled' } : {}),
      // The undo of an edit that armed a fired reminder: it is fired again, so it waits for nothing.
      ...(undo_fired && row.status === 'scheduled' ? { status: 'fired' } : {}),
    });
  },
  invert: ({ entity_id, before }): Inverse | undefined => {
    const patch = Object.fromEntries(
      UPDATE_COLUMNS.filter((column) => before && Object.hasOwn(before, column)).map((column) => [
        column,
        before?.[column] ?? null,
      ]),
    );
    if (Object.keys(patch).length === 0) return undefined;
    return inverse(updateReminder, {
      id: entity_id,
      patch,
      ...(before?.['status'] === 'fired' ? { undo_fired: true } : {}),
    });
  },
});

/** The undo of a snooze: the snooze before it, or none, and fired again when it had fired. */
function restoreSnooze({ entity_id, before }: Change): Inverse | undefined {
  if (!before) return undefined;
  const until = before['snoozed_until'];
  if (typeof until === 'string') return inverse(snoozeReminder, { id: entity_id, until });
  return inverse(unsnoozeReminder, {
    id: entity_id,
    ...(before['status'] === 'fired' ? { undo_fired: true } : {}),
  });
}

/**
 * Snoozes a reminder until `until` (Behavior 7): the notification's Snooze options, computed on the device when the
 * button is pressed (`snoozeUntil`), so a press uploaded later keeps its moment. `fire_at` keeps the rule's time. A
 * fired reminder fires again at `until`; a cancelled one is not snoozed.
 */
export const snoozeReminder = defineCommand({
  name: 'reminder.snooze',
  v: 1,
  clientCallable: true,
  args: z.strictObject({ id: idSchema, until: instantSchema }),
  touches: { reminders: ['status', 'snoozed_until'] },
  run: async (context, { id, until }) => {
    const row = await reminderRow(context, id);
    if (row.status === 'cancelled') throw new CommandError('E_STATUS_TRANSITION', ['reminders']);
    await context.update('reminders', id, { status: 'snoozed', snoozed_until: until });
  },
  invert: restoreSnooze,
});

/**
 * Ends a snooze: the reminder waits for its rule's time again. Undoes a snooze that followed no other one; with
 * `undo_fired`, of a reminder that had fired, which is fired again.
 */
export const unsnoozeReminder = defineCommand({
  name: 'reminder.unsnooze',
  v: 1,
  clientCallable: true,
  args: z.strictObject({ id: idSchema, undo_fired: undoFiredSchema }),
  touches: { reminders: ['status', 'snoozed_until'] },
  run: async (context, { id, undo_fired }) => {
    const row = await reminderRow(context, id);
    if (row.status !== 'snoozed') return;
    await context.update('reminders', id, {
      status: undo_fired ? 'fired' : 'scheduled',
      snoozed_until: null,
    });
  },
  invert: restoreSnooze,
});

/**
 * Cancels a reminder that waits (scheduled or snoozed): it never fires, and devices drop their local notification on
 * the next sync (Behavior 6a). A fired or cancelled one stays as it is. The snooze time stays, for the undo.
 */
export const cancelReminder = defineCommand({
  name: 'reminder.cancel',
  v: 1,
  clientCallable: true,
  args: z.strictObject({ id: idSchema }),
  touches: { reminders: ['status'] },
  run: async (context, { id }) => {
    const row = await reminderRow(context, id);
    if (row.status === 'scheduled' || row.status === 'snoozed') {
      await context.update('reminders', id, { status: 'cancelled' });
    }
  },
  invert: ({ entity_id }): Inverse => inverse(restoreReminder, { id: entity_id }),
});

/** Brings a cancelled reminder back, snoozed when it was. The undo of a cancel (and of a create's undo). */
export const restoreReminder = defineCommand({
  name: 'reminder.restore',
  v: 1,
  clientCallable: true,
  args: z.strictObject({ id: idSchema }),
  touches: { reminders: ['status'] },
  run: async (context, { id }) => {
    const row = await reminderRow(context, id);
    if (row.status !== 'cancelled') return;
    await context.update('reminders', id, {
      status: row.snoozed_until === null ? 'scheduled' : 'snoozed',
    });
  },
  invert: ({ entity_id }): Inverse => inverse(cancelReminder, { id: entity_id }),
});

/** Which reminders `recomputeReminders` takes: one item's (its due changed), or every waiting one (the owner's clock). */
export type RecomputeScope =
  | { item_id: string }
  /** `rules`: only the waiting reminders of these rules, the ones a settings change can move. */
  | { all: true; rules: readonly ReminderRule[] };

const ALL_RULES: readonly ReminderRule[] = ['absolute', 'relative_to_due', 'prayer_anchor'];

/**
 * The rules whose `fire_at` a change of `user_settings` from `before` to `after` can move: every rule when the zone
 * changed; `prayer_anchor` when the place or the prayer method did; `relative_to_due` when `brief_time` did. Empty:
 * no reminder moves, and `settings.update` reads none (a theme, a nudge level, another planning field).
 */
export function rulesMovedBy(before: Row, after: Row): ReminderRule[] {
  const same = (column: string) => (before[column] ?? null) === (after[column] ?? null);
  if (!same('timezone')) return [...ALL_RULES];
  const method = (row: Row) => readSettings('time_prefs', row['time_prefs']).prayer_method;
  const brief = (row: Row) => readSettings('planning_prefs', row['planning_prefs']).brief_time;
  return [
    ...(brief(before) === brief(after) ? [] : (['relative_to_due'] as const)),
    ...(same('location_lat') && same('location_lng') && method(before) === method(after)
      ? []
      : (['prayer_anchor'] as const)),
  ];
}

/**
 * Evaluates `fire_at` again (Behavior 4): for the reminders of an item whose due changed, inside the command that
 * changed it (`items.postpone` T5.3-01, the due editor T4.2-17), or for every waiting reminder when the owner's zone,
 * place or `brief_time` changed (`settings.update`; the travel prompt T4.3-10). `previousZone` is the zone the stored
 * times were computed in. The command declares `RECOMPUTE_TOUCHES` and locks the item first when it changes one.
 *
 * A reminder relative to a due that is gone is cancelled. One relative to a due that moved later arms again when it had
 * fired. Cancelled reminders stay as they are; a snoozed one keeps its snooze.
 */
export async function recomputeReminders(
  context: CommandContext<typeof RECOMPUTE_TOUCHES>,
  scope: RecomputeScope,
  previousZone?: string,
): Promise<void> {
  const clock = await reminderClockOf(context);
  const now = new Date(context.now);
  const rows: Row[] = [];
  if ('item_id' in scope)
    rows.push(...(await context.find('reminders', { item_id: scope.item_id })));
  else {
    // One after the other: a transaction runs one statement at a time.
    for (const rule of scope.rules) {
      for (const status of ['scheduled', 'snoozed'] as const) {
        rows.push(...(await context.find('reminders', { status, rule })));
      }
    }
  }
  // One read per item, not per reminder: the Repo finds by equal columns only, so a batch of ids is no query of its.
  const items = new Map<string, ReminderItem | null>();
  // In the order of their ids, so that the device and the server write the same changes in the same order.
  for (const id of rows.map((row) => row['id'] as string).sort()) {
    const row = await reminderRow(context, id);
    if (row.status === 'cancelled') continue;
    if ('all' in scope && row.status === 'fired') continue;
    const itemId = row['item_id'] as string;
    if (!items.has(itemId)) {
      const item = await context.get('items', itemId);
      items.set(itemId, item && item['deleted_at'] === null ? itemOf(item) : null);
    }
    const item = items.get(itemId);
    if (!item) continue;
    const fire = recomputeFireAt(row, item, clock, now, previousZone ?? clock.zone);
    if (!fire.ok) {
      if (row.status !== 'fired') await context.update('reminders', id, { status: 'cancelled' });
      continue;
    }
    const fire_at = fire.fire_at.toISOString();
    if (fire_at === row.fire_at) continue;
    const rearm = row.status === 'fired' && fire.fire_at.getTime() > now.getTime();
    await context.update('reminders', id, { fire_at, ...(rearm ? { status: 'scheduled' } : {}) });
  }
}

export const REMINDER_COMMANDS = [
  createReminder,
  updateReminder,
  snoozeReminder,
  unsnoozeReminder,
  cancelReminder,
  restoreReminder,
] as const;
