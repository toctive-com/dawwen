// SPDX-License-Identifier: AGPL-3.0-only
// What an item and its place may hold (02-architecture §2.3, §2.4, E4 F4.2). The database checks the same limits
// (packages/db items.ts); a device has no constraints and checks these through DEVICE_ROWS (§3.4.2).
import { z } from 'zod';
import type { ItemType } from './enums.js';

/** `project_groups.name`, `projects.name` and `tags.name`, in characters: as long as a workspace name. */
export const PLACE_NAME_MAX = 60;
/** `items.title`, in characters. The body holds the rest. */
export const ITEM_TITLE_MAX = 500;
/** Subtasks nest at most this deep under a top item (F4.2 Behavior 6). Commands keep it (T4.2-05). */
export const ITEM_DEPTH_MAX = 3;

/** The types that have a status (F4.2 Behavior 3). Every other type has none. */
export const ITEM_TYPES_WITH_STATUS = ['task', 'follow_up'] as const satisfies readonly ItemType[];

export const hasStatus = (type: ItemType): boolean =>
  (ITEM_TYPES_WITH_STATUS as readonly ItemType[]).includes(type);

/** The dominant language of an item's content. */
export const itemLangSchema = z.enum(['ar-EG', 'en', 'mixed']);

/** The free-text fields that can derive from external text (`items.tainted_fields`, §9.3 rule 2a). */
export const taintableFieldSchema = z.enum(['title', 'body']);

// ── Recurrence (F4.3 Behavior 3, 02 §2.4, T4.3-04) ──────────────────────────────────────────────────────────────────

/** `item_occurrence_overrides.fields`, in characters: an occurrence's location. */
export const OCCURRENCE_LOCATION_MAX = 200;

/**
 * What one occurrence changes of its series (`item_occurrence_overrides.fields`, F4.3 Behavior 3): its title, location,
 * notes (the item's `body`) and priority. A key that is missing keeps the series' value.
 */
export const occurrenceFieldsSchema = z.strictObject({
  title: z.string().trim().min(1).max(ITEM_TITLE_MAX).optional(),
  location: z.string().trim().max(OCCURRENCE_LOCATION_MAX).optional(),
  notes: z.string().optional(),
  priority: z.int().min(1).max(4).nullable().optional(),
});
export type OccurrenceFields = z.infer<typeof occurrenceFieldsSchema>;

/**
 * The key of an occurrence of a day series (RFC 5545 RECURRENCE-ID `VALUE=DATE`): its day at 00:00 UTC, so that the key
 * does not move when the owner changes zone. `items.original_date` holds the same day; the database checks that both
 * agree. A timed occurrence's key is its instant by the rule.
 */
export const dayOccurrenceKey = (date: string): string => `${date}T00:00:00.000Z`;
