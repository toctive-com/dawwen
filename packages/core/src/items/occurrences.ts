// SPDX-License-Identifier: AGPL-3.0-only
// The occurrences of a series as rows (E4 F4.3 Behavior 3, T4.3-04): an occurrence becomes its own `items` row only when
// it needs its own state. For a task series that is always the next open one, so the planner, F5.4's counting and
// `plan_entries` see exactly one open occurrence (F4.3-AC8): the first is made with the series (`items.setRecurrence`),
// each next one when the one before is completed or cancelled (`moveStatus`). An event occurrence is made when the owner
// attaches Dawwen data to it (`occurrences.materialize`). The other occurrences exist only in `expand()`.
//
// The id of an occurrence is `deterministicId(tenant, 'items', series_id, original_start)`, so two offline devices
// that make the same occurrence make one row, which merges field by field (F4.3 edge cases, §3.4 rule 11). This file
// has no commands: `commands.ts` (status) and `recurrence.ts` (the recurrence commands) share it.
import type { CommandContext } from '../commands/define.js';
import { CommandError } from '../commands/errors.js';
import type { Json, Row } from '../commands/repo.js';
import type { ItemStatus, ItemType } from '../enums.js';
import { deterministicId } from '../ids.js';
import { hasStatus, type OccurrenceFields } from '../items.js';
import { reminderClockOf } from '../reminders/commands.js';
import {
  type ItemSeries,
  nextOccurrenceAfter,
  type OccurrenceOverride,
  occurrenceAt,
  occurrenceKey,
  seriesOfItem,
} from '../time/recurrence.js';
import { type Occurrence, occurrencesFrom, parseRRule } from '../time/rrule.js';
import { fromLocal, isoDate, localDateOf } from '../time/zone.js';
import { isClosedStatus } from './status-machine.js';

/** The types that repeat: tasks and follow-ups (a template and its occurrences) and events (F4.3 Behavior 3). */
export const RECURRING_TYPES = [
  'task',
  'follow_up',
  'event',
] as const satisfies readonly ItemType[];

export const occurrenceItemId = (tenantId: string, seriesId: string, key: string): string =>
  deterministicId(tenantId, 'items', seriesId, key);

export const occurrenceOverrideId = (tenantId: string, seriesId: string, key: string): string =>
  deterministicId(tenantId, 'item_occurrence_overrides', seriesId, key);

/** The columns that an occurrence and a split-off series copy from their series. */
export const COPIED_COLUMNS = [
  'workspace_id',
  'project_id',
  'goal_id',
  'type',
  'title',
  'body',
  'lang',
  'priority',
  'all_day',
  'sort_key',
  'estimate_min',
  'energy',
] as const;

/** The timing columns of an occurrence or a series. */
const TIMING_COLUMNS = ['due_at', 'due_date', 'due_precision', 'start_at', 'end_at'] as const;

/** What a command that makes occurrences writes. */
export const OCCURRENCE_TOUCHES = {
  items: [
    ...COPIED_COLUMNS,
    ...TIMING_COLUMNS,
    'status',
    'series_id',
    'original_start',
    'original_date',
    'deleted_at',
  ],
  item_tags: ['item_id', 'tag_id', 'deleted_at'],
  item_people: ['item_id', 'person_id', 'role', 'deleted_at'],
  item_occurrence_overrides: ['materialized_item_id'],
} as const;

type Context = CommandContext;

const text = (value: Json | undefined): string | null => (typeof value === 'string' ? value : null);

/** The series of an item row in `zone`, or `E_RECURRENCE start` when it has nothing to repeat from. */
export function seriesOfRow(row: Row, zone: string): ItemSeries {
  const series = seriesOfItem(
    {
      rrule: text(row['rrule']),
      due_at: text(row['due_at']),
      due_date: text(row['due_date']),
      start_at: text(row['start_at']),
      end_at: text(row['end_at']),
      all_day: row['all_day'] === true,
    },
    zone,
  );
  if (!series) throw new CommandError('E_RECURRENCE', ['start']);
  return series;
}

/** A live series, locked with the series split from it and from which it was (`lineageOf`): an item with a rule. */
export async function liveSeries(context: Context, id: string, field = 'series_id'): Promise<Row> {
  await lockSeriesOf(context, [id]);
  const row = (await lineageOf(context, id)).find((one) => idOf(one) === id);
  if (!row || row['deleted_at'] !== null) throw new CommandError('E_NOT_FOUND', [field]);
  if (text(row['rrule']) === null) throw new CommandError('E_NOT_FOUND', [field]);
  return row;
}

/**
 * Locks the series of the items `ids` with their lineages (an occurrence's series, or the item when it is a series),
 * before the caller locks the items. The server's lock order, so two commands wait instead of deadlocking: the projects
 * of the lineages first (a made occurrence or a split-off series goes into its series' project, and `project.move`
 * holds its project while it moves the items), then the lineages in the order of their roots' ids, each from the root
 * down (`lineageOf`), then the other items. `projects: false` for a command that holds the project already. A series
 * that changed project between the read and the lock is refused like a row that changed under the command.
 */
export async function lockSeriesOf(
  context: Context,
  ids: readonly string[],
  { projects = true }: { projects?: boolean } = {},
): Promise<void> {
  const roots = new Set<string>();
  for (const id of ids) {
    const row = await context.get('items', id);
    if (!row) continue;
    const seriesId =
      text(row['series_id']) ??
      (text(row['rrule']) !== null || text(row['split_from_id']) !== null ? id : null);
    if (seriesId !== null) roots.add(await rootOf(context, seriesId));
  }
  const ordered = [...roots].sort();
  const held = new Set<string>();
  if (projects) {
    for (const root of ordered) {
      for (const id of await lineageIds(context, root)) {
        const project = text((await context.get('items', id))?.['project_id']);
        if (project !== null) held.add(project);
      }
    }
    for (const project of [...held].sort()) await context.lock('projects', project);
  }
  for (const root of ordered) {
    for (const row of await lineageOf(context, root)) {
      const project = text(row['project_id']);
      if (projects && project !== null && !held.has(project)) {
        throw new CommandError('E_NOT_FOUND', ['items']);
      }
    }
  }
}

/** The owner's zone, from `user_settings` (Africa/Cairo without one). */
export const zoneOf = async (context: Context): Promise<string> =>
  (await reminderClockOf(context)).zone;

/** The overrides of a series, as `expand()` reads them. */
export async function overridesOf(
  context: Context,
  seriesId: string,
): Promise<OccurrenceOverride[]> {
  const rows = await context.find('item_occurrence_overrides', { item_id: seriesId });
  return rows.map((row) => ({
    original_start: text(row['original_start']) ?? '',
    new_start_at: text(row['new_start_at']),
    new_end_at: text(row['new_end_at']),
    cancelled: row['cancelled'] === true,
    fields: (row['fields'] ?? {}) as OccurrenceFields,
    materialized_item_id: text(row['materialized_item_id']),
    deleted_at: text(row['deleted_at']),
  }));
}

/** The rows of a series' occurrences, live and deleted, by key: a device and the server read them in one order. */
export async function occurrenceRowsOf(context: Context, seriesId: string): Promise<Row[]> {
  const rows = await context.find('items', { series_id: seriesId });
  return rows.sort((a, b) => keyOf(a).localeCompare(keyOf(b)) || idOf(a).localeCompare(idOf(b)));
}

/** The key of an occurrence row, as ISO 8601 in UTC. */
export const keyOf = (row: Row) => new Date(text(row['original_start']) ?? 0).toISOString();
const idOf = (row: Row) => text(row['id']) ?? '';

/** A live occurrence row that is not completed or cancelled. */
export const isOpen = (row: Row) =>
  row['deleted_at'] === null &&
  typeof row['status'] === 'string' &&
  !isClosedStatus(row['status'] as ItemStatus);

/**
 * The timing of the occurrence of `series` (an item row) at `occurrence`, moved by `override`: a task's `due_*` from the
 * rule with the series' precision, an event's `start_at`/`end_at` with the series' length (an all-day one from the
 * start of its day in `zone`).
 */
export function timingOf(
  seriesRow: Row,
  series: ItemSeries,
  occurrence: Occurrence,
  zone: string,
  override?: Pick<OccurrenceOverride, 'new_start_at' | 'new_end_at'>,
): Record<(typeof TIMING_COLUMNS)[number], string | null> {
  const isEvent = text(seriesRow['start_at']) !== null;
  const ruleStart =
    occurrence.at ?? fromLocal({ ...occurrence.date, hour: 0, minute: 0 }, zone).instant;
  const start = override?.new_start_at ? new Date(override.new_start_at) : ruleStart;
  if (isEvent) {
    const seriesStart = new Date(text(seriesRow['start_at'])!).getTime();
    const seriesEnd = text(seriesRow['end_at']);
    const end = override?.new_end_at
      ? new Date(override.new_end_at)
      : seriesEnd === null
        ? null
        : new Date(start.getTime() + new Date(seriesEnd).getTime() - seriesStart);
    return {
      due_at: null,
      due_date: null,
      due_precision: null,
      start_at: start.toISOString(),
      end_at: end?.toISOString() ?? null,
    };
  }
  const precision = text(seriesRow['due_precision']);
  if (series.time.kind === 'day') {
    const day = override?.new_start_at ? localDateOf(start, zone) : occurrence.date;
    return {
      due_at: null,
      due_date: isoDate(day),
      due_precision: precision,
      start_at: null,
      end_at: null,
    };
  }
  return {
    due_at: start.toISOString(),
    due_date: null,
    due_precision: precision,
    start_at: null,
    end_at: null,
  };
}

/** Copies the live tags and people of `fromId` to `toId` (link tables, §2.3: a removed link comes back). */
export async function copyLinks(context: Context, fromId: string, toId: string): Promise<void> {
  const { tenantId } = context.session;
  const byId = (a: Row, b: Row) => idOf(a).localeCompare(idOf(b));
  const tags = await context.find('item_tags', { item_id: fromId, deleted_at: null });
  for (const link of tags.sort(byId)) {
    const tagId = text(link['tag_id'])!;
    const id = deterministicId(tenantId, 'item_tags', toId, tagId);
    if (await context.lock('item_tags', id))
      await context.update('item_tags', id, { deleted_at: null });
    else await context.insert('item_tags', { id, item_id: toId, tag_id: tagId });
  }
  const people = await context.find('item_people', { item_id: fromId, deleted_at: null });
  for (const link of people.sort(byId)) {
    const personId = text(link['person_id'])!;
    const role = text(link['role'])!;
    const id = deterministicId(tenantId, 'item_people', toId, personId, role);
    if (await context.lock('item_people', id)) {
      await context.update('item_people', id, { deleted_at: null });
    } else {
      await context.insert('item_people', { id, item_id: toId, person_id: personId, role });
    }
  }
}

/**
 * Makes the row of the occurrence of `seriesRow` at `key`, with the series' title, tags, people and project, its own
 * status and the due or span of the rule, moved and patched by the occurrence's override. Nothing about postponements is
 * copied: the new row has none, so its count starts at 0 (F4.3 Behavior 3). A row that exists already is kept, and one
 * that was deleted (the undo of a completion) comes back. Returns the row's id. `series` replaces the one the row
 * gives for a rule «من آخر مرة», whose next occurrence counts from the completion, off the grid of DTSTART.
 */
export async function materializeOccurrence(
  context: Context,
  seriesRow: Row,
  key: string,
  zone: string,
  series: ItemSeries = seriesOfRow(seriesRow, zone),
): Promise<string> {
  const seriesId = idOf(seriesRow);
  const occurrence = occurrenceAt(series, key, zone);
  if (!occurrence) throw new CommandError('E_RECURRENCE', ['not_occurrence']);
  const original = occurrenceKey(occurrence);
  const { tenantId } = context.session;
  const overrideId = occurrenceOverrideId(tenantId, seriesId, original);
  const overrideRow = await context.lock('item_occurrence_overrides', overrideId);
  const override = overrideRow && overrideRow['deleted_at'] === null ? overrideRow : undefined;
  if (override?.['cancelled'] === true) throw new CommandError('E_RECURRENCE', ['cancelled']);

  const [existing] = (await occurrenceRowsOf(context, seriesId)).filter(
    (row) => keyOf(row) === original,
  );
  if (existing) {
    if (existing['deleted_at'] !== null) {
      await context.update('items', idOf(existing), { deleted_at: null });
    }
    return idOf(existing);
  }
  const id = occurrenceItemId(tenantId, seriesId, original);
  const fields = (override?.['fields'] ?? {}) as OccurrenceFields;
  const copied = Object.fromEntries(
    COPIED_COLUMNS.map((column) => [column, seriesRow[column] ?? null]),
  );
  const type = text(seriesRow['type']) as ItemType;
  await context.insert('items', {
    ...copied,
    id,
    status: hasStatus(type) ? 'todo' : null,
    ...timingOf(seriesRow, series, occurrence, zone, {
      new_start_at: text(override?.['new_start_at']),
      new_end_at: text(override?.['new_end_at']),
    }),
    ...(fields.title === undefined ? {} : { title: fields.title }),
    ...(fields.notes === undefined ? {} : { body: fields.notes }),
    ...(fields.priority === undefined ? {} : { priority: fields.priority }),
    series_id: seriesId,
    original_start: original,
    original_date: occurrence.at === null ? isoDate(occurrence.date) : null,
  });
  await copyLinks(context, seriesId, id);
  if (override && override['materialized_item_id'] !== id) {
    await context.update('item_occurrence_overrides', overrideId, { materialized_item_id: id });
  }
  return id;
}

const isLiveSeries = (row: Row) => row['deleted_at'] === null && text(row['rrule']) !== null;

/**
 * The series that «دي والجاية» split from one another (`split_from_id`), `seriesId`'s among them, live and deleted, from
 * the first: to the owner they are one repeating task, with one open occurrence (F4.3-AC8). Children in id order, so a
 * device and the server read them alike.
 */
export async function lineageOf(context: Context, seriesId: string): Promise<Row[]> {
  const rows: Row[] = [];
  for (const id of await lineageIds(context, seriesId)) {
    const row = await context.lock('items', id);
    if (row) rows.push(row);
  }
  return rows;
}

/** The first series of the lineage of `seriesId`, read without locks. */
async function rootOf(context: Context, seriesId: string): Promise<string> {
  let rootId = seriesId;
  for (const seen = new Set([rootId]); ;) {
    const up = text((await context.get('items', rootId))?.['split_from_id']);
    if (up === null || seen.has(up)) return rootId;
    seen.add(up);
    rootId = up;
  }
}

/**
 * The ids of the lineage of `seriesId`, read without locks: the root, then each level in id order. The order in which
 * the server locks them, so two commands on one lineage wait instead of deadlocking.
 */
async function lineageIds(context: Context, seriesId: string): Promise<string[]> {
  const ids: string[] = [];
  const visited = new Set<string>();
  for (const queue = [await rootOf(context, seriesId)]; queue.length > 0;) {
    const id = queue.shift()!;
    if (visited.has(id)) continue;
    visited.add(id);
    ids.push(id);
    const children = await context.find('items', { split_from_id: id });
    queue.push(...children.map(idOf).sort());
  }
  return ids;
}

/**
 * Refuses to bring back a series of a «دي والجاية» lineage while it and a live series of the lineage would repeat the
 * same days (F4.3): the nearest live series it continues repeats on its first day or later, or it repeats on the first
 * day of the nearest live series that continues it, on each branch. By the rules as they are now: the undo of a split
 * gave the earlier series those days back. A series with no live neighbour in its lineage, or whose neighbours' days
 * do not meet its own, comes back.
 */
export async function assertNoOverlap(context: Context, row: Row): Promise<void> {
  if (text(row['rrule']) === null) return;
  const zone = await zoneOf(context);
  const overlap = () => new CommandError('E_RECURRENCE', ['split_overlap']);
  const seen = new Set([idOf(row)]);
  for (let up = text(row['split_from_id']); up !== null && !seen.has(up);) {
    seen.add(up);
    const one = await context.get('items', up);
    if (!one) break;
    if (isLiveSeries(one)) {
      const from = firstKeyOf(row, zone);
      if (from !== null && repeatsFrom(one, from, zone)) throw overlap();
      break;
    }
    up = text(one['split_from_id']);
  }
  for (const queue = [idOf(row)]; queue.length > 0;) {
    const id = queue.shift()!;
    const children = await context.find('items', { split_from_id: id });
    for (const child of children.sort((a, b) => idOf(a).localeCompare(idOf(b)))) {
      const childId = idOf(child);
      if (seen.has(childId)) continue;
      seen.add(childId);
      if (!isLiveSeries(child)) {
        queue.push(childId);
        continue;
      }
      const from = firstKeyOf(child, zone);
      if (from !== null && repeatsFrom(row, from, zone)) throw overlap();
    }
  }
}

/** The key of the first occurrence of a series row, or null when it has none. */
function firstKeyOf(row: Row, zone: string): string | null {
  const [first] = occurrencesFrom(seriesOfRow(row, zone), new Date(0), zone);
  return first ? occurrenceKey(first) : null;
}

/** Whether a series row has an occurrence at the key `from` or later. */
function repeatsFrom(row: Row, from: string, zone: string): boolean {
  // From two days before: a day key and a prayer anchor can put one day's occurrence on the evening before.
  const since = new Date(new Date(from).getTime() - 2 * 86_400_000);
  for (const occurrence of occurrencesFrom(seriesOfRow(row, zone), since, zone)) {
    if (occurrenceKey(occurrence) >= from) return true;
  }
  return false;
}

/**
 * Refuses a second open occurrence of a task series and the series split from it (F4.3-AC8). `isSame` names the row
 * the command makes or moves, which may be open already.
 */
export async function assertNoOtherOpen(
  context: Context,
  seriesId: string,
  isSame: (row: Row) => boolean,
): Promise<void> {
  for (const series of await lineageOf(context, seriesId)) {
    const rows = await occurrenceRowsOf(context, idOf(series));
    if (rows.some((row) => isOpen(row) && !isSame(row))) {
      throw new CommandError('E_RECURRENCE', ['open_occurrence']);
    }
  }
}

/**
 * After an occurrence of a task series was completed or cancelled: makes the next one. Nothing when the series was
 * deleted or already has an open occurrence (another device made it).
 */
export async function materializeNext(context: Context, occurrenceRow: Row): Promise<void> {
  const seriesId = text(occurrenceRow['series_id']);
  const key = text(occurrenceRow['original_start']);
  if (seriesId === null || key === null || !hasStatus(occurrenceRow['type'] as ItemType)) return;
  const lineage = await lineageOf(context, seriesId);
  const seriesRow = lineage.find((row) => idOf(row) === seriesId);
  if (!seriesRow || !isLiveSeries(seriesRow)) return;
  await nextInLineage(context, lineage, key);
}

/**
 * Makes the first occurrence after `afterKey` of the task series `seriesId` or of a series split from it: when the
 * series ended at a split, the series that continues it goes on (F4.3-AC8). By the rule from the owner's day, or from
 * that day for a rule «من آخر مرة» (F4.3 edge cases). The day is the one the owner acted on (`issuedAt`) in their zone,
 * so the device and the server make the same occurrence however late the command syncs. Nothing when one of them has
 * an open occurrence or all ended.
 */
export async function materializeNextAfter(
  context: Context,
  seriesId: string,
  afterKey: string,
): Promise<void> {
  await nextInLineage(context, await lineageOf(context, seriesId), afterKey);
}

async function nextInLineage(context: Context, lineage: Row[], afterKey: string): Promise<void> {
  for (const series of lineage) {
    if ((await occurrenceRowsOf(context, idOf(series))).some(isOpen)) return;
  }
  const zone = await zoneOf(context);
  const today = localDateOf(new Date(context.issuedAt), zone);
  let best: { row: Row; series: ItemSeries; next: Occurrence } | undefined;
  for (const row of lineage.filter(isLiveSeries)) {
    const series = seriesOfRow(row, zone);
    const next = nextOccurrenceAfter(series, afterKey, {
      zone,
      today,
      overrides: await overridesOf(context, idOf(row)),
    });
    if (next && (!best || occurrenceKey(next) < occurrenceKey(best.next))) {
      best = { row, series, next };
    }
  }
  if (!best) return;
  const fromCompletion = parseRRule(best.series.rrule).from === 'completion';
  await materializeOccurrence(
    context,
    best.row,
    occurrenceKey(best.next),
    zone,
    fromCompletion ? { ...best.series, start: best.next.date } : best.series,
  );
}
