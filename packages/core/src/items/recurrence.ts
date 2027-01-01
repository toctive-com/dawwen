// SPDX-License-Identifier: AGPL-3.0-only
// The recurrence commands (E4 F4.3 Behavior 3, T4.3-04). All run offline, like the other item fields (02 §3.4.1
// "Items"): the owner repeats a task, skips «عدّي المرة دي» or moves one occurrence, and edits «دي والجاية» on a
// phone without a network, and each is one action group that one undo takes back (F4.3-AC9).
//
// - `items.setRecurrence` gives an item its rule (or changes it for the whole series); a task series gets its first
//   open occurrence at once (`occurrences.ts`).
// - `occurrences.override` skips, moves or edits one occurrence that has no row of its own; `occurrences.updateOverride`
//   changes or removes an override by its id (also the undo of the first).
// - `occurrences.materialize` gives an occurrence its own row: the next task occurrence, or an event occurrence that
//   the owner attaches Dawwen data to (notes, people, a meeting, tasks).
// - `items.splitSeries` is «دي والجاية»: the series ends before the occurrence, and a new series starts there with the
//   edit, taking the later overrides and occurrences with it. `items.joinSeries` is its undo, and `occurrences.reassign`
//   moves one occurrence (the redo of a join).
import { z } from 'zod';
import { type AnyCommand, type Change, defineCommand, type Inverse } from '../commands/define.js';
import { CommandError } from '../commands/errors.js';
import type { Json, Row } from '../commands/repo.js';
import { type ItemType, itemPrioritySchema } from '../enums.js';
import { idSchema } from '../ids.js';
import { instantSchema } from '../instant.js';
import { hasStatus, occurrenceFieldsSchema } from '../items.js';
import { occurrenceAt, occurrenceKey, splitRule } from '../time/recurrence.js';
import { formatRRule, occurrencesFrom, parseRRule } from '../time/rrule.js';
import {
  deleteItem,
  invertMaterialized,
  itemBodySchema,
  itemTitleSchema,
  restoreItem,
} from './commands.js';
import {
  assertNoOtherOpen,
  COPIED_COLUMNS,
  copyLinks,
  isOpen,
  keyOf,
  lineageOf,
  liveSeries,
  lockSeriesOf,
  materializeNextAfter,
  materializeOccurrence,
  OCCURRENCE_TOUCHES,
  occurrenceOverrideId,
  occurrenceRowsOf,
  RECURRING_TYPES,
  seriesOfRow,
  timingOf,
  zoneOf,
} from './occurrences.js';

/** Called only when a change is undone, so it may name a command defined further down. */
const inverse = ({ name, v }: AnyCommand, args: Json): Inverse => ({ name, v, args });

const text = (value: Json | undefined): string | null => (typeof value === 'string' ? value : null);

/** A parsed patch as columns: JSON drops the keys that are absent. */
const columnsOf = (patch: object): Row => JSON.parse(JSON.stringify(patch)) as Row;

/** An RRULE that `core/time/rrule.ts` evaluates (RFC 5545 subset plus `X-DAWWEN-FROM=COMPLETION`), stored canonical. */
const rruleSchema = z
  .string()
  .max(500)
  .transform((value, context) => {
    try {
      return formatRRule(parseRRule(value));
    } catch {
      context.addIssue({ code: 'custom', message: 'Not a supported RRULE' });
      return z.NEVER;
    }
  });

/** An occurrence key (`original_start`): ISO 8601 in UTC, as rows store it. */
const keySchema = instantSchema.transform((value) => new Date(value).toISOString());

// ── items.setRecurrence ─────────────────────────────────────────────────────────────────────────────────────────────

export const setRecurrence = defineCommand({
  name: 'items.setRecurrence',
  v: 1,
  clientCallable: true,
  args: z.strictObject({
    id: idSchema,
    /**
     * The rule, in the owner's zone, from the item's due or start (RFC 5545 DTSTART); a preset of the picker is written
     * by `presetRule`. Null: the item no longer repeats, allowed only while no occurrence has a row (end a series with
     * UNTIL instead, so its history stays).
     */
    rrule: rruleSchema.nullable(),
  }),
  touches: { ...OCCURRENCE_TOUCHES, items: [...OCCURRENCE_TOUCHES.items, 'rrule'] },
  run: async (context, { id, rrule }) => {
    // The first occurrence goes into the item's project: the project before the item, as `project.move` locks them.
    const project = text((await context.get('items', id))?.['project_id']);
    if (project !== null) await context.lock('projects', project);
    const row = await context.lock('items', id);
    if (!row || row['deleted_at'] !== null) throw new CommandError('E_NOT_FOUND', ['id']);
    if (text(row['project_id']) !== project) throw new CommandError('E_NOT_FOUND', ['id']);
    const type = row['type'] as ItemType;
    if (!(RECURRING_TYPES as readonly ItemType[]).includes(type)) {
      throw new CommandError('E_RECURRENCE', ['type']);
    }
    if (row['series_id'] !== null) throw new CommandError('E_RECURRENCE', ['occurrence']);
    const before = text(row['rrule']);
    if (before === rrule) return;
    if (rrule === null) {
      const live = (await occurrenceRowsOf(context, id)).filter(
        (one) => one['deleted_at'] === null,
      );
      if (live.length > 0) throw new CommandError('E_RECURRENCE', ['has_occurrences']);
      await context.update('items', id, { rrule: null });
      return;
    }
    const zone = await zoneOf(context);
    const series = seriesOfRow({ ...row, rrule }, zone);
    await context.update('items', id, { rrule });
    // A new task series shows its first occurrence at once: the template itself is hidden from lists (F4.3 Behavior 3).
    if (before === null && hasStatus(type)) {
      // From DTSTART: the due the owner gave is the first occurrence when the rule has it.
      for (const first of occurrencesFrom(series, new Date(0), zone)) {
        await materializeOccurrence(context, { ...row, rrule }, occurrenceKey(first), zone);
        break;
      }
    }
  },
  invert: (change): Inverse | null | undefined => {
    const { entity_type, entity_id, before } = change;
    if (entity_type === 'items' && before && Object.hasOwn(before, 'rrule')) {
      return inverse(setRecurrence, { id: entity_id, rrule: text(before['rrule']) });
    }
    return invertMaterialized(change);
  },
});

// ── occurrences.materialize ─────────────────────────────────────────────────────────────────────────────────────────

const occurrenceArgs = { series_id: idSchema, original_start: keySchema };

export const materialize = defineCommand({
  name: 'occurrences.materialize',
  v: 1,
  clientCallable: true,
  /** The row's id is `deterministicId(tenant, 'items', series_id, original_start)`: the arguments give it. */
  args: z.strictObject(occurrenceArgs),
  touches: OCCURRENCE_TOUCHES,
  run: async (context, { series_id, original_start }) => {
    const seriesRow = await liveSeries(context, series_id);
    if (hasStatus(seriesRow['type'] as ItemType)) {
      await assertNoOtherOpen(
        context,
        series_id,
        (row) => row['series_id'] === series_id && keyOf(row) === original_start,
      );
    }
    await materializeOccurrence(context, seriesRow, original_start, await zoneOf(context));
  },
  invert: invertMaterialized,
});

// ── occurrences.override / occurrences.updateOverride ───────────────────────────────────────────────────────────────

const overrideFields = {
  /** «عدّي المرة دي». */
  cancelled: z.boolean().optional(),
  /** Where the occurrence moved; null: back to the rule's time. */
  new_start_at: instantSchema.nullable().optional(),
  new_end_at: instantSchema.nullable().optional(),
  /** The whole patch of the series' fields for this occurrence. */
  fields: occurrenceFieldsSchema.optional(),
};

const spanHolds = (patch: {
  new_start_at?: string | null | undefined;
  new_end_at?: string | null | undefined;
}) => !patch.new_start_at || !patch.new_end_at || patch.new_start_at <= patch.new_end_at;

const OVERRIDE_COLUMNS = ['cancelled', 'new_start_at', 'new_end_at', 'fields'] as const;

const OVERRIDE_TOUCHES = {
  item_occurrence_overrides: ['item_id', 'original_start', ...OVERRIDE_COLUMNS, 'deleted_at'],
} as const;

/** The undo of an override change: the values of `before`, or the removal of a new override. */
function invertOverride({ entity_type, entity_id, before }: Change): Inverse | undefined {
  if (entity_type !== 'item_occurrence_overrides') return undefined;
  if (before === null) return inverse(updateOverride, { id: entity_id, patch: { removed: true } });
  const patch: Record<string, Json> = {};
  for (const column of OVERRIDE_COLUMNS) {
    if (Object.hasOwn(before, column)) patch[column] = before[column] ?? null;
  }
  if (Object.hasOwn(before, 'deleted_at')) patch['removed'] = before['deleted_at'] !== null;
  return Object.keys(patch).length > 0
    ? inverse(updateOverride, { id: entity_id, patch })
    : undefined;
}

export const overrideOccurrence = defineCommand({
  name: 'occurrences.override',
  v: 1,
  clientCallable: true,
  args: z.strictObject({
    ...occurrenceArgs,
    patch: z
      .strictObject(overrideFields)
      .refine((patch) => Object.keys(patch).length > 0)
      .refine(spanHolds, { path: ['new_end_at'] }),
  }),
  touches: OVERRIDE_TOUCHES,
  run: async (context, { series_id, original_start, patch }) => {
    const seriesRow = await liveSeries(context, series_id);
    const zone = await zoneOf(context);
    if (!occurrenceAt(seriesOfRow(seriesRow, zone), original_start, zone)) {
      throw new CommandError('E_RECURRENCE', ['not_occurrence']);
    }
    const own = (await occurrenceRowsOf(context, series_id)).find(
      (row) =>
        row['deleted_at'] === null &&
        text(row['original_start']) !== null &&
        new Date(text(row['original_start'])!).toISOString() === original_start,
    );
    // An occurrence with its own row is changed as that item (its status, due, title).
    if (own) throw new CommandError('E_RECURRENCE', ['materialized']);
    const id = occurrenceOverrideId(context.session.tenantId, series_id, original_start);
    const row = await context.lock('item_occurrence_overrides', id);
    if (!row) {
      await context.insert('item_occurrence_overrides', {
        id,
        item_id: series_id,
        original_start,
        ...columnsOf(patch),
      });
    } else {
      await context.update('item_occurrence_overrides', id, {
        ...columnsOf(patch),
        deleted_at: null,
      });
    }
  },
  invert: invertOverride,
});

export const updateOverride = defineCommand({
  name: 'occurrences.updateOverride',
  v: 1,
  clientCallable: true,
  args: z.strictObject({
    /** `deterministicId(tenant, 'item_occurrence_overrides', series_id, original_start)`. */
    id: idSchema,
    patch: z
      .strictObject({
        ...overrideFields,
        /** True: the override no longer applies (a soft delete); false: it applies again. */
        removed: z.boolean().optional(),
      })
      .refine((patch) => Object.keys(patch).length > 0)
      .refine(spanHolds, { path: ['new_end_at'] }),
  }),
  touches: OVERRIDE_TOUCHES,
  run: async (context, { id, patch: { removed, ...patch } }) => {
    const row = await context.lock('item_occurrence_overrides', id);
    if (!row) throw new CommandError('E_NOT_FOUND', ['id']);
    const deleted =
      removed === undefined
        ? {}
        : { deleted_at: removed ? (row['deleted_at'] ?? context.now) : null };
    await context.update('item_occurrence_overrides', id, { ...columnsOf(patch), ...deleted });
  },
  invert: invertOverride,
});

// ── items.splitSeries / occurrences.reassign ────────────────────────────────────────────────────────────────────────

/** What «دي والجاية» changes of the series from the split on, and of its open occurrences. */
const seriesPatchSchema = z.strictObject({
  title: itemTitleSchema.optional(),
  body: itemBodySchema.optional(),
  priority: itemPrioritySchema.nullable().optional(),
});
const PATCHED_COLUMNS = ['title', 'body', 'priority'] as const;

export const reassignOccurrence = defineCommand({
  name: 'occurrences.reassign',
  v: 1,
  clientCallable: true,
  args: z.strictObject({
    /** An occurrence row. */
    id: idSchema,
    series_id: idSchema,
    patch: seriesPatchSchema.optional(),
  }),
  touches: { items: ['series_id', ...PATCHED_COLUMNS] },
  run: async (context, { id, series_id, patch = {} }) => {
    const current = await context.get('items', id);
    if (!current || current['series_id'] === null) throw new CommandError('E_NOT_FOUND', ['id']);
    // The series before the occurrence: the lock order of `lineageOf`.
    const series =
      current['series_id'] === series_id ? undefined : await liveSeries(context, series_id);
    const row = (await context.lock('items', id))!;
    if (series) {
      if (series['type'] !== row['type']) throw new CommandError('E_RECURRENCE', ['type']);
      // One row per occurrence (the unique key of 02 §2.4), refused before the database would.
      const key = keyOf(row);
      const taken = (await occurrenceRowsOf(context, series_id)).some(
        (one) => one['id'] !== id && keyOf(one) === key,
      );
      if (taken) throw new CommandError('E_RECURRENCE', ['materialized']);
      if (hasStatus(row['type'] as ItemType) && isOpen(row)) {
        await assertNoOtherOpen(context, series_id, (one) => one['id'] === id);
      }
    }
    await context.update('items', id, { series_id, ...patch });
  },
  invert: ({ entity_id, before }): Inverse | undefined => {
    if (!before || typeof before['series_id'] !== 'string') return undefined;
    const patch = Object.fromEntries(
      PATCHED_COLUMNS.filter((column) => Object.hasOwn(before, column)).map((column) => [
        column,
        before[column] ?? null,
      ]),
    );
    return inverse(reassignOccurrence, {
      id: entity_id,
      series_id: before['series_id'],
      ...(Object.keys(patch).length > 0 ? { patch } : {}),
    });
  },
});

export const splitSeries = defineCommand({
  name: 'items.splitSeries',
  v: 1,
  clientCallable: true,
  args: z.strictObject({
    series_id: idSchema,
    /** The occurrence from which the edit applies: its key. */
    from: keySchema,
    /** Made by the device, so the device and the server make the same series. */
    new_series_id: idSchema,
    patch: seriesPatchSchema.extend({ rrule: rruleSchema.optional() }),
  }),
  touches: {
    ...OCCURRENCE_TOUCHES,
    items: [...OCCURRENCE_TOUCHES.items, 'rrule', 'split_from_id'],
    item_occurrence_overrides: [
      'item_id',
      'original_start',
      ...OVERRIDE_COLUMNS,
      'materialized_item_id',
      'deleted_at',
    ],
  },
  run: async (context, { series_id, from, new_series_id, patch: { rrule: newRule, ...patch } }) => {
    const seriesRow = await liveSeries(context, series_id);
    const zone = await zoneOf(context);
    const series = seriesOfRow(seriesRow, zone);
    const occurrence = occurrenceAt(series, from, zone);
    if (!occurrence) throw new CommandError('E_RECURRENCE', ['not_occurrence']);
    const { before, after } = splitRule(series, occurrence.date);
    if (before === null) throw new CommandError('E_RECURRENCE', ['first_occurrence']);
    if (await context.get('items', new_series_id)) {
      throw new CommandError('E_ALREADY_EXISTS', ['new_series_id']);
    }
    const type = seriesRow['type'] as ItemType;
    const copied = Object.fromEntries(
      COPIED_COLUMNS.map((column) => [column, seriesRow[column] ?? null]),
    );
    // The old series first: the new one starts on the split occurrence, at the rule's time.
    await context.update('items', series_id, { rrule: before });
    await context.insert('items', {
      ...copied,
      ...patch,
      id: new_series_id,
      status: hasStatus(type) ? 'todo' : null,
      rrule: newRule ?? after,
      split_from_id: series_id,
      ...timingOf(seriesRow, series, occurrence, zone),
    });
    await copyLinks(context, series_id, new_series_id);

    const { tenantId } = context.session;
    const later = (key: Json | undefined) =>
      typeof key === 'string' && new Date(key).getTime() >= new Date(from).getTime();
    const overrides = await context.find('item_occurrence_overrides', {
      item_id: series_id,
      deleted_at: null,
    });
    const byKey = (a: Row, b: Row) =>
      new Date(text(a['original_start'])!).getTime() -
      new Date(text(b['original_start'])!).getTime();
    for (const row of overrides.filter((one) => later(one['original_start'])).sort(byKey)) {
      const key = new Date(text(row['original_start'])!).toISOString();
      const id = occurrenceOverrideId(tenantId, new_series_id, key);
      await context.insert('item_occurrence_overrides', {
        id,
        item_id: new_series_id,
        original_start: key,
        cancelled: row['cancelled'] ?? false,
        new_start_at: row['new_start_at'] ?? null,
        new_end_at: row['new_end_at'] ?? null,
        fields: row['fields'] ?? {},
        materialized_item_id: row['materialized_item_id'] ?? null,
      });
      await context.update('item_occurrence_overrides', text(row['id'])!, {
        deleted_at: context.now,
      });
    }
    // The occurrences from the split on follow the new series; the open ones take the edit (F4.3 edge cases).
    const occurrences = await occurrenceRowsOf(context, series_id);
    for (const row of occurrences.filter((one) => later(one['original_start']))) {
      await context.update('items', text(row['id'])!, {
        series_id: new_series_id,
        ...(isOpen(row) ? patch : {}),
      });
    }
    // A task keeps one open occurrence: while the earlier series has one, completing its last makes the first of the
    // new series (`materializeNext`); with none open, the new series makes its first now.
    if (hasStatus(type)) {
      await materializeNextAfter(
        context,
        new_series_id,
        new Date(new Date(from).getTime() - 1).toISOString(),
      );
    }
  },
  invert: (change): Inverse | null | undefined => {
    const { entity_type, entity_id, before, after } = change;
    if (entity_type === 'items') {
      // `items.joinSeries` undoes the split's changes in the new series and is the first inverse to run, so when it
      // refuses (`split_later`), nothing of the undo applied. The occurrence the split made (or brought back from a
      // delete) goes first: it is deleted again, not kept in the earlier series.
      if (before === null && after['split_from_id'] === undefined) {
        return inverse(joinSeries, { made: { id: entity_id } });
      }
      if (
        before !== null &&
        typeof before['deleted_at'] === 'string' &&
        Object.hasOwn(after, 'deleted_at') &&
        after['deleted_at'] === null
      ) {
        return inverse(joinSeries, { made: { id: entity_id, deleted_at: before['deleted_at'] } });
      }
      // Then everything in the new series goes back to the earlier one, what the split moved and what came later. The
      // new series' fields at the split tell which values of an open occurrence were the split's.
      if (before === null) {
        const fields = Object.fromEntries(
          PATCHED_COLUMNS.filter((column) => Object.hasOwn(after, column)).map((column) => [
            column,
            after[column] ?? null,
          ]),
        );
        return inverse(joinSeries, { id: entity_id, fields });
      }
      // Then the earlier series gets its rule back.
      if (before !== null && Object.hasOwn(before, 'rrule')) {
        return inverse(setRecurrence, { id: entity_id, rrule: text(before['rrule']) });
      }
    }
    // The moved occurrences and overrides, the links of the new series and an occurrence made in it: the join's.
    return null;
  },
});

/**
 * The undo of «دي والجاية» for the new series: what is in it goes back to the series it continues, and it is deleted.
 * It takes back both what the split moved and what came into the new series after it, such as the occurrence that a
 * completion made there, so the joined series keeps its one open occurrence (F4.3-AC8); the split's other changes have
 * no inverse of their own but the earlier series' rule, so a refusal here leaves the whole undo unapplied.
 * An occurrence whose key the earlier series has a row for is deleted instead, and an open occurrence takes the
 * earlier series' fields, as the split gave it the new ones. The overrides made on the new series move the same way.
 * Refused while a series split from this one is live (`split_later`): the undo of a split goes after the undo of the
 * splits made later, as the undo stack has them.
 */
export const joinSeries = defineCommand({
  name: 'items.joinSeries',
  v: 1,
  clientCallable: true,
  args: z
    .strictObject({
      /** A series that `items.splitSeries` made (`split_from_id`): everything in it goes back. */
      id: idSchema.optional(),
      /**
       * The new series' fields when it was split off: an open occurrence with one of these values gets the earlier
       * series' back. Missing: the new series' values now.
       */
      fields: seriesPatchSchema.optional(),
      /**
       * Instead of `id`: the occurrence that the split made in the new series, deleted again, or one it brought back
       * from a delete, deleted as it was (`deleted_at`).
       */
      made: z.strictObject({ id: idSchema, deleted_at: instantSchema.optional() }).optional(),
    })
    .refine((args) => (args.id === undefined) !== (args.made === undefined), { path: ['id'] }),
  touches: {
    ...OCCURRENCE_TOUCHES,
    items: [...OCCURRENCE_TOUCHES.items, 'rrule', 'split_from_id'],
    item_occurrence_overrides: [
      'item_id',
      'original_start',
      ...OVERRIDE_COLUMNS,
      'materialized_item_id',
      'deleted_at',
    ],
  },
  run: async (context, { id: seriesId, fields: atSplit, made }) => {
    const id = seriesId ?? text((await context.get('items', made!.id))?.['series_id']);
    if (id === null) throw new CommandError('E_NOT_FOUND', ['made']);
    await lockSeriesOf(context, [id]);
    const lineage = await lineageOf(context, id);
    const split = lineage.find((row) => row['id'] === id);
    const intoId = text(split?.['split_from_id']);
    const into = lineage.find((row) => row['id'] === intoId);
    if (!split || !into || into['deleted_at'] !== null) {
      throw new CommandError('E_NOT_FOUND', ['id']);
    }
    // A later «دي والجاية» of this series is undone first: joining now would give the earlier series back the days
    // that the later series has, so both would repeat them.
    if (lineage.some((row) => row['split_from_id'] === id && row['deleted_at'] === null)) {
      throw new CommandError('E_RECURRENCE', ['split_later']);
    }
    if (made) {
      const row = await context.lock('items', made.id);
      if (row && row['deleted_at'] === null) {
        // The moment it had, within what it can have been: not after now, and not before the row existed, so no
        // device can date a delete back and have the purge take the row before its grace (§9.4).
        const now = new Date(context.now).getTime();
        const created = Date.parse(text(row['created_at']) ?? context.now);
        const given = made.deleted_at === undefined ? now : Date.parse(made.deleted_at);
        const at = Math.min(now, Math.max(given, Number.isNaN(created) ? now : created));
        await context.update('items', made.id, { deleted_at: new Date(at).toISOString() });
      }
      return;
    }
    const into_id = intoId!;
    const earlier = new Set((await occurrenceRowsOf(context, into_id)).map(keyOf));
    // An open occurrence that has the new series' value at the split of a field gets the earlier one's back; a value of
    // its own, or one given later, stays.
    const splitValue = (column: (typeof PATCHED_COLUMNS)[number]) =>
      atSplit && Object.hasOwn(atSplit, column) ? atSplit[column] : split[column];
    const fieldsOf = (row: Row) =>
      Object.fromEntries(
        PATCHED_COLUMNS.filter(
          (column) => (row[column] ?? null) === (splitValue(column) ?? null),
        ).map((column) => [column, into[column] ?? null]),
      );
    let reopen: string | undefined;
    for (const row of await occurrenceRowsOf(context, id)) {
      const rowId = text(row['id'])!;
      if (earlier.has(keyOf(row))) {
        // One row per key: the earlier series' row stays, and this one is deleted (a deleted one stays where it is).
        if (row['deleted_at'] !== null) continue;
        if (isOpen(row)) reopen ??= keyOf(row);
        await context.update('items', rowId, { deleted_at: context.now });
      } else {
        await context.update('items', rowId, {
          series_id: into_id,
          ...(isOpen(row) ? fieldsOf(row) : {}),
        });
      }
    }
    const { tenantId } = context.session;
    const overrides = await context.find('item_occurrence_overrides', {
      item_id: id,
      deleted_at: null,
    });
    for (const row of overrides.sort((a, b) => keyOf(a).localeCompare(keyOf(b)))) {
      const key = keyOf(row);
      const target = occurrenceOverrideId(tenantId, into_id, key);
      const existing = await context.lock('item_occurrence_overrides', target);
      const values = {
        cancelled: row['cancelled'] ?? false,
        new_start_at: row['new_start_at'] ?? null,
        new_end_at: row['new_end_at'] ?? null,
        fields: row['fields'] ?? {},
        materialized_item_id: row['materialized_item_id'] ?? null,
      };
      if (!existing) {
        await context.insert('item_occurrence_overrides', {
          id: target,
          item_id: into_id,
          original_start: key,
          ...values,
        });
      } else if (existing['deleted_at'] !== null) {
        await context.update('item_occurrence_overrides', target, { ...values, deleted_at: null });
      }
      await context.update('item_occurrence_overrides', text(row['id'])!, {
        deleted_at: context.now,
      });
    }
    if (split['deleted_at'] === null) {
      await context.update('items', id, { deleted_at: context.now });
    }
    // An open occurrence deleted for a key the earlier series has: the earlier series makes its own again.
    if (reopen !== undefined && hasStatus(into['type'] as ItemType)) {
      await materializeNextAfter(
        context,
        into_id,
        new Date(new Date(reopen).getTime() - 1).toISOString(),
      );
    }
  },
  invert: (change): Inverse | null | undefined => {
    const { entity_type, entity_id, before } = change;
    if (entity_type === 'item_occurrence_overrides') return invertOverride(change) ?? null;
    if (entity_type !== 'items') return null;
    if (before === null) return inverse(deleteItem, { id: entity_id });
    if (Object.hasOwn(before, 'deleted_at')) {
      return before['deleted_at'] === null
        ? inverse(restoreItem, { id: entity_id })
        : inverse(deleteItem, { id: entity_id });
    }
    return reassignOccurrence.invert?.(change);
  },
});

export const RECURRENCE_COMMANDS = [
  setRecurrence,
  materialize,
  overrideOccurrence,
  updateOverride,
  reassignOccurrence,
  splitSeries,
  joinSeries,
] as const;
