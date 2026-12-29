// SPDX-License-Identifier: AGPL-3.0-only
// `ViewQuery`: what a list, board, calendar or saved view shows (E4 F4.5 Behavior 1). One grammar for the screens, saved
// views and the agent (`views.open`, `items.list`), compiled by `compile.ts` to the SQL of a device and of the server.
import { z } from 'zod';
import {
  filingStateSchema,
  itemEnergySchema,
  itemPersonRoleSchema,
  itemPrioritySchema,
  itemProvenanceSchema,
  itemStatusSchema,
  itemTypeSchema,
} from '../enums.js';

/** Ids in one filter. Bounds the parameters of a query, whatever a saved view or the agent sends. */
export const VIEW_IDS_MAX = 50;
/** Characters of the text filter `q`. */
export const VIEW_TEXT_MAX = 100;
/** Sort keys after the grouping. */
export const VIEW_SORT_MAX = 4;
/** Rows a query returns at most; a list pages by narrowing its filters, not by offsets. */
export const VIEW_LIMIT_MAX = 1000;
export const VIEW_LIMIT_DEFAULT = 500;
/** The largest `postponed_min` that makes sense: more postponements than days in the sync window (400). */
export const VIEW_POSTPONED_MAX = 1000;

/**
 * No lone surrogate, which SQLite and Postgres would read differently. `String.prototype.isWellFormed` is ES2024, which
 * Hermes may lack, so the check is by hand.
 */
export function wellFormed(text: string): boolean {
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
      index++;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return false;
    }
  }
  return true;
}

const ids = z.array(z.uuid()).min(1).max(VIEW_IDS_MAX);
const anyOf = <Value extends string | number>(schema: z.ZodType<Value>, max: number) =>
  z.array(schema).min(1).max(max);

/**
 * Where the items live: the active scope of the device (F4.1 Behavior 4), or workspaces named by a saved view or the
 * agent. Archived workspaces are not left out: their items stay findable (F4.1 Behavior 6).
 */
export const viewScopeSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('portfolio') }),
  z.strictObject({ kind: z.literal('workspace'), id: z.uuid() }),
  z.strictObject({ kind: z.literal('workspaces'), ids }),
]);
export type ViewScope = z.infer<typeof viewScopeSchema>;

/** Inclusive days of the user's calendar. An open end is unbounded. */
export const viewDateRangeSchema = z
  .strictObject({ from: z.iso.date().optional(), to: z.iso.date().optional() })
  .refine(({ from, to }) => from !== undefined || to !== undefined, 'A range needs an end')
  .refine(({ from, to }) => !from || !to || from <= to, 'A range ends after it starts');
export type ViewDateRange = z.infer<typeof viewDateRangeSchema>;

/** The due presets of F4.5 Behavior 1, relative to the user-day (D-037). */
export const viewDuePresetSchema = z.enum(['overdue', 'today', 'this_week', 'no_date']);
export type ViewDuePreset = z.infer<typeof viewDuePresetSchema>;

export const viewFiltersSchema = z.strictObject({
  type: anyOf(itemTypeSchema, itemTypeSchema.options.length).optional(),
  status: anyOf(itemStatusSchema, itemStatusSchema.options.length).optional(),
  priority: anyOf(itemPrioritySchema, itemPrioritySchema.values.size).optional(),
  project_id: ids.optional(),
  /** Items of the projects in these project groups. */
  group_id: ids.optional(),
  /** Items with any of these tags. */
  tag_id: ids.optional(),
  /** Items linked to any of these people, in `person_role` when it is given. */
  person_id: ids.optional(),
  /** Alone: items with anybody in this role ("مستني من حد"). */
  person_role: itemPersonRoleSchema.optional(),
  goal_id: ids.optional(),
  due: z.union([z.strictObject({ preset: viewDuePresetSchema }), viewDateRangeSchema]).optional(),
  /** A range of days, or `null` for items not planned for a day. */
  scheduled_for: viewDateRangeSchema.nullable().optional(),
  energy: anyOf(itemEnergySchema, itemEnergySchema.options.length).optional(),
  filing_state: anyOf(filingStateSchema, filingStateSchema.options.length).optional(),
  provenance: anyOf(itemProvenanceSchema, itemProvenanceSchema.options.length).optional(),
  /** Items postponed at least this many times, counted from `item_postponements` (F4.5 Behavior 1). */
  postponed_min: z.int().min(1).max(VIEW_POSTPONED_MAX).optional(),
  /** With (or without) live sub-items. */
  has_subtasks: z.boolean().optional(),
  /**
   * Text in the title or the body, as written: the folded keyword search of F3.5 needs the device index of T3.5-20, and
   * joins this filter then. No control characters, so the same text reaches SQLite and Postgres.
   */
  q: z
    .string()
    .trim()
    .min(1)
    .max(VIEW_TEXT_MAX)
    // eslint-disable-next-line no-control-regex -- refusing them is the point
    .refine((text) => !/[\u0000-\u001f\u007f]/u.test(text) && wellFormed(text), 'Not plain text')
    .optional(),
});
export type ViewFilters = z.infer<typeof viewFiltersSchema>;

export const viewSortFieldSchema = z.enum([
  'priority',
  'due',
  'created',
  'updated',
  /** The fractional `sort_key` that the owner drags. */
  'manual',
  'postponed',
]);
export type ViewSortField = z.infer<typeof viewSortFieldSchema>;

export const viewSortSchema = z.strictObject({
  field: viewSortFieldSchema,
  dir: z.enum(['asc', 'desc']).default('asc'),
});
export type ViewSort = z.infer<typeof viewSortSchema>;

export const viewGroupBySchema = z.enum([
  'none',
  'due_bucket',
  'project',
  'priority',
  'workspace',
  'status',
  'person',
]);
export type ViewGroupBy = z.infer<typeof viewGroupBySchema>;

/** The due buckets of the list, in their order (F4.5 Behavior 2): متأخر، النهارده، بكرة، الأسبوع ده، بعد كده، من غير ميعاد. */
export const DUE_BUCKETS = [
  'overdue',
  'today',
  'tomorrow',
  'this_week',
  'later',
  'no_date',
] as const;
export type DueBucket = (typeof DUE_BUCKETS)[number];

export const viewQuerySchema = z.strictObject({
  scope: viewScopeSchema.default({ kind: 'portfolio' }),
  filters: viewFiltersSchema.default({}),
  /** After the group. Ties end with the item id, so the order is total. */
  sort: z
    .array(viewSortSchema)
    .max(VIEW_SORT_MAX)
    .refine(
      (keys) => new Set(keys.map(({ field }) => field)).size === keys.length,
      'A sort field appears once',
    )
    .default([{ field: 'manual', dir: 'asc' }]),
  group_by: viewGroupBySchema.default('none'),
  limit: z.int().min(1).max(VIEW_LIMIT_MAX).default(VIEW_LIMIT_DEFAULT),
});
/** A checked query, with its defaults. */
export type ViewQuery = z.infer<typeof viewQuerySchema>;
/** A query as a saved view, a screen or the agent writes it. */
export type ViewQueryInput = z.input<typeof viewQuerySchema>;
