// SPDX-License-Identifier: AGPL-3.0-only
// `postponeItem` (E5 T5.3-01), shared by the F4.5 swipe, picker and `z`, the moves of close-the-day (F5.3) and the
// agent's `items.postpone`. It moves what puts the item in its bucket (F4.5 Behavior 2, "What moves") to the day the
// device resolved (`postponeTarget` of `core/time`: the next workday, or a day of the picker), and inserts one
// `item_postponements` row when the F5.4 predicate says a commitment moved later. It never writes `postponed_count`
// or `last_postponed_at`: the server recounts them from the rows (02 §2.4), and a device counts its rows. The undo
// sets the old days back (`items.setDates`) and tombstones the row (`items.removePostponement`, set-once
// `deleted_at`, 02 §3.4 rule 7), so the count drops back.
import { z } from 'zod';
import { type CommandContext, defineCommand, type Inverse } from '../commands/define.js';
import { CommandError } from '../commands/errors.js';
import type { Json, Row } from '../commands/repo.js';
import { duePrecisionSchema, type ItemStatus, postponementSourceSchema } from '../enums.js';
import { idSchema } from '../ids.js';
import { instantSchema } from '../instant.js';
import { type DayMove, isPostponement } from '../planning/postponement.js';
import { RECOMPUTE_TOUCHES, recomputeReminders } from '../reminders/commands.js';
import {
  addDays,
  daysBetween,
  fromLocal,
  isoDate,
  isZone,
  type LocalDate,
  localDateOf,
  parseIsoDate,
  toLocal,
} from '../time/zone.js';
import { lockIdOf } from './commands.js';
import { isClosedStatus } from './status-machine.js';

/** A day, `YYYY-MM-DD`, that exists. */
const daySchema = z.iso.date().refine((text) => parseIsoDate(text) !== null);

/** The paths that postpone: the F4.5 surfaces, close-the-day and the agent. A plan's moves (`plan`) come with F5.1. */
export const postponeSourceSchema = postponementSourceSchema.exclude(['plan']);

/** The columns that a postpone moves, and that its undo sets back. */
const DATE_COLUMNS = [
  'scheduled_for',
  'due_at',
  'due_date',
  'due_precision',
  'start_at',
  'end_at',
] as const;
type DatePatch = Partial<Record<(typeof DATE_COLUMNS)[number], string | null | undefined>>;

const text = (value: Json | undefined): string | null => (typeof value === 'string' ? value : null);

/** The columns that a reminder relative to the due reads (F4.3 Behavior 4). */
const DUE_COLUMNS = ['due_at', 'due_date', 'due_precision'] as const;

/**
 * Writes the days and moves the reminders of the item with its due (F4.3 Behavior 4, `recomputeReminders`), in the same
 * change. The item is locked already; the reminders come after it (docs/commands.md, lock order).
 */
async function writeDates(
  context: CommandContext<{ items: typeof DATE_COLUMNS } & typeof RECOMPUTE_TOUCHES>,
  id: string,
  patch: DatePatch,
): Promise<void> {
  if (Object.keys(patch).length === 0) return;
  await context.update('items', id, patch);
  if (DUE_COLUMNS.some((column) => Object.hasOwn(patch, column))) {
    await recomputeReminders(context, { item_id: id });
  }
}

/**
 * The undo of a change of the item's reminders is the undo of its days: `items.setDates` evaluates them again from the
 * due it gives back, so the change of a reminder needs no inverse of its own (`null`, 02 §5.4).
 */
const followsDates = (entityType: string) => entityType === 'reminders';

/**
 * The same clock time `days` later in `zone`, the seconds kept. A time that the new day skips (spring forward) moves to
 * the first minute after the gap (F2.4 Behavior 5).
 */
function laterOnClock(instant: string, days: number, zone: string): string {
  const moment = new Date(instant);
  const wall = toLocal(moment, zone);
  const day = addDays(wall, days);
  // Zones are whole minutes off UTC, so what is below the minute stays.
  const rest = moment.getTime() % 60_000;
  const moved = fromLocal({ ...day, hour: wall.hour, minute: wall.minute }, zone).instant;
  return new Date(moved.getTime() + rest).toISOString();
}

interface Plan {
  patch: DatePatch;
  /** The day that moved, for the F5.4 predicate. None for an event: its time is no commitment of F5.4. */
  move?: Omit<DayMove, 'locked'>;
}

/** What a postpone of `item` to `to` changes. The patch is empty when the item is on that day already. */
function planOf(item: Row, to: LocalDate, zone: string): Plan | undefined {
  const target = isoDate(to);
  const startAt = text(item['start_at']);
  // A Dawwen event moves its start and its end by the same number of days (F4.5 Behavior 2).
  if (item['type'] === 'event' && startAt !== null) {
    const days = daysBetween(localDateOf(new Date(startAt), zone), to);
    if (days === 0) return undefined;
    const endAt = text(item['end_at']);
    return {
      patch: {
        start_at: laterOnClock(startAt, days, zone),
        ...(endAt === null ? {} : { end_at: laterOnClock(endAt, days, zone) }),
      },
    };
  }
  const scheduled = text(item['scheduled_for']);
  const dueAt = text(item['due_at']);
  const dueDate = text(item['due_date']);
  // In its bucket by its own day: that day moves. Without one, and without a due date, it just gets a day.
  if (scheduled !== null || (dueAt === null && dueDate === null)) {
    return {
      patch: scheduled === target ? {} : { scheduled_for: target },
      move: { field: 'scheduled_for', from: scheduled, to: target },
    };
  }
  // In its bucket only by its due date: the due date moves. `exact` keeps its clock time, the others become the day.
  const from = dueAt === null ? dueDate : isoDate(localDateOf(new Date(dueAt), zone));
  if (from === null) return undefined;
  const move = { field: 'due' as const, from, to: target };
  if (from === target) return { patch: {}, move };
  if (dueAt !== null && item['due_precision'] === 'exact') {
    const days = daysBetween(localDateOf(new Date(dueAt), zone), to);
    return { patch: { due_at: laterOnClock(dueAt, days, zone) }, move };
  }
  return { patch: { due_at: null, due_date: target, due_precision: 'day' }, move };
}

/** True while the owner's lock of `field` holds (§3.4 rule 6): `field ∈ lockedFields(item)`. */
async function isLocked(context: CommandContext, itemId: string, field: string): Promise<boolean> {
  const lock = await context.lock('item_field_locks', lockIdOf(context, itemId, field));
  return lock !== undefined && lock['unlocked_at'] === null;
}

const inverse = (name: string, args: Json): Inverse => ({ name, v: 1, args });

/** The undo of a change of the days: the old values of the columns it changed. */
function restoreDates(entityId: string, before: Row | null): Inverse | undefined {
  const patch = Object.fromEntries(
    DATE_COLUMNS.filter((column) => before && Object.hasOwn(before, column)).map((column) => [
      column,
      before?.[column] ?? null,
    ]),
  );
  return Object.keys(patch).length > 0
    ? inverse('items.setDates', { id: entityId, patch })
    : undefined;
}

export const postponeItem = defineCommand({
  name: 'items.postpone',
  v: 1,
  clientCallable: true,
  args: z.strictObject({
    id: idSchema,
    /** The day the device resolved: `postponeTarget` (the next workday), or a day of the picker. */
    to_date: daySchema,
    /** Where the owner postponed: `ui` (F4.5), `close_day` (F5.3) or `agent` (`items.postpone`). */
    source: postponeSourceSchema,
    /** The id of the `item_postponements` row, used only when the move counts (F5.4). */
    postponement_id: idSchema,
    /**
     * The day the device saw the item on (`scheduled_for`, else the due day). Two devices that postpone it offline from
     * that day make two rows, although the second finds it moved already (F4.5-AC10, F5.4-AC9). Missing: the day
     * the item is on when the command runs.
     */
    from_date: daySchema.nullable().optional(),
    /**
     * The IANA zone that the item's days are read in: its workspace's, else the user's. An exact due time and an
     * event keep their clock time in it.
     */
    zone: z.string().refine(isZone),
  }),
  touches: {
    items: DATE_COLUMNS,
    item_postponements: ['item_id', 'from_date', 'to_date', 'source', 'at'],
    ...RECOMPUTE_TOUCHES,
  },
  run: async (context, { id, to_date, source, postponement_id, from_date, zone }) => {
    const item = await context.lock('items', id);
    if (!item || item['deleted_at'] !== null) throw new CommandError('E_NOT_FOUND', ['items']);
    // Done or cancelled, also on another device while this one was offline: there is nothing left to postpone.
    const status = text(item['status']);
    if (status !== null && isClosedStatus(status as ItemStatus)) return;
    const to = parseIsoDate(to_date);
    const plan = to && planOf(item, to, zone);
    if (!plan) return;
    await writeDates(context, id, plan.patch);
    if (!plan.move) return;
    const move = { ...plan.move, from: from_date === undefined ? plan.move.from : from_date };
    const locked = move.field === 'scheduled_for' && (await isLocked(context, id, move.field));
    if (!isPostponement({ ...move, locked })) return;
    await context.insert('item_postponements', {
      id: postponement_id,
      item_id: id,
      from_date: move.from,
      to_date: move.to,
      source,
      at: context.now,
    });
  },
  invert: ({ entity_type, entity_id, before }): Inverse | null | undefined => {
    if (followsDates(entity_type)) return null;
    return entity_type === 'item_postponements'
      ? inverse('items.removePostponement', { id: entity_id })
      : restoreDates(entity_id, before);
  },
});

/** A patch of the days: the columns of the item that a postpone moves, as they were. */
const datePatchSchema = z
  .strictObject({
    scheduled_for: daySchema.nullable().optional(),
    due_at: instantSchema.nullable().optional(),
    due_date: daySchema.nullable().optional(),
    due_precision: duePrecisionSchema.nullable().optional(),
    start_at: instantSchema.nullable().optional(),
    end_at: instantSchema.nullable().optional(),
  })
  .refine((patch) => Object.keys(patch).length > 0);

/** The CHECKs of `items` on its days (02 §2.4), for the row as the patch leaves it. */
function datesFit(item: Row, patch: DatePatch): boolean {
  const row = { ...item, ...patch };
  const hasDue = row['due_at'] !== null || row['due_date'] !== null;
  const start = text(row['start_at']);
  const end = text(row['end_at']);
  return (
    (row['due_precision'] !== null) === hasDue && (start === null || end === null || start <= end)
  );
}

/**
 * Sets the days of an item back, without a lock (§3.4 rule 6): the undo of a postpone. The edit of the days on the item
 * screen, which locks what it sets, is `items.update` (T4.2-17).
 */
export const setItemDates = defineCommand({
  name: 'items.setDates',
  v: 1,
  clientCallable: true,
  args: z.strictObject({ id: idSchema, patch: datePatchSchema }),
  touches: { items: DATE_COLUMNS, ...RECOMPUTE_TOUCHES },
  run: async (context, { id, patch }) => {
    const item = await context.lock('items', id);
    if (!item || item['deleted_at'] !== null) throw new CommandError('E_NOT_FOUND', ['items']);
    if (!datesFit(item, patch)) throw new CommandError('E_INVALID_ARGS', ['patch']);
    await writeDates(context, id, patch);
  },
  invert: ({ entity_type, entity_id, before }) =>
    followsDates(entity_type) ? null : restoreDates(entity_id, before),
});

/**
 * Tombstones a postponement: the undo of a postpone. `deleted_at` is set once (02 §3.4 rule 7): a second remove, also
 * from another device, keeps the first moment, and nothing clears it, so this change has no undo of its own.
 */
export const removePostponement = defineCommand({
  name: 'items.removePostponement',
  v: 1,
  clientCallable: true,
  args: z.strictObject({ id: idSchema }),
  touches: { item_postponements: ['deleted_at'] },
  run: async (context, { id }) => {
    const found = await context.get('item_postponements', id);
    const itemId = text(found?.['item_id']);
    if (itemId === null) throw new CommandError('E_NOT_FOUND', ['item_postponements']);
    // Items before the rows that hang on them (docs/commands.md, lock order), as `items.postpone` does.
    await context.lock('items', itemId);
    const row = await context.lock('item_postponements', id);
    if (row && row['deleted_at'] === null) {
      await context.update('item_postponements', id, { deleted_at: context.now });
    }
  },
});

export const POSTPONE_COMMANDS = [postponeItem, setItemDates, removePostponement] as const;
