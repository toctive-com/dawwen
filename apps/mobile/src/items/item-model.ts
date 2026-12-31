// SPDX-License-Identifier: AGPL-3.0-only
// What the item screen and the item rows decide (E4 F4.2 Behaviors 7 and 8, T4.2-08), without React, so it is tested on
// rows alone: which container a window gets, which statuses a chip offers, what the header checkbox does, which tags fit,
// and which key of a keyboard does what. The screens only show it and run the commands of `item-actions.ts`.
import {
  canTransition,
  hasStatus,
  isClosedStatus,
  ITEM_PRIORITIES,
  type ItemPriority,
  itemPrioritySchema,
  type ItemStatus,
  itemStatusSchema,
  type ItemType,
  itemTypeSchema,
} from '@dawwen/core';
import {
  type KeyBinding,
  matchesKeys,
  type PressedKey,
  type ShortcutPlace,
  type WindowClass,
} from '@dawwen/ui';

/** The item of the screen. The deleted one too: it shows "اتمسحت" instead of the "not here" state. */
export const ITEM_QUERY =
  'SELECT id, workspace_id, project_id, parent_item_id, type, title, status, priority, completed_at, deleted_at ' +
  'FROM items WHERE id = ?';

/** The title of the parent, for its chip. */
export const PARENT_QUERY = 'SELECT id, title, deleted_at FROM items WHERE id = ?';

/** The project of the item, for its chip. */
export const PROJECT_QUERY = 'SELECT id, name, deleted_at FROM projects WHERE id = ?';

/** The tags on the item. */
export const ITEM_TAGS_QUERY =
  'SELECT id, item_id, tag_id FROM item_tags WHERE item_id = ? AND deleted_at IS NULL';

/** Every live tag: the menu offers those that fit the item's workspace. */
export const TAGS_QUERY =
  'SELECT id, name, workspace_id FROM tags WHERE deleted_at IS NULL ORDER BY name, id';

export interface ItemDetailRow {
  id: string;
  workspace_id: string;
  project_id: string | null;
  parent_item_id: string | null;
  type: string;
  title: string;
  status: string | null;
  priority: number | null;
  completed_at: string | null;
  deleted_at: string | null;
}

export interface NamedRow {
  id: string;
  title?: string;
  name?: string;
  deleted_at?: string | null;
}

export interface ItemTagRow {
  id: string;
  item_id: string;
  tag_id: string;
}

export interface TagRow {
  id: string;
  name: string;
  workspace_id: string | null;
}

/**
 * What a chip, a row and a menu need of an item. Lists that read fewer columns leave the rest out, and the chip of a
 * missing field is not shown on their rows.
 */
export interface ItemFacts {
  id: string;
  type: ItemType;
  title: string;
  status: ItemStatus | null;
  priority?: ItemPriority | null;
}

/** The facts of a row of `items`. A value from an older or newer server that this build does not know counts as none. */
export function factsOf(row: {
  id: string;
  type: string;
  title: string;
  status: string | null;
  priority?: number | null;
}): ItemFacts {
  const type = itemTypeSchema.safeParse(row.type).data ?? 'note';
  return {
    id: row.id,
    type,
    title: row.title,
    status: hasStatus(type) ? (itemStatusSchema.safeParse(row.status).data ?? null) : null,
    ...(row.priority !== undefined && {
      priority: itemPrioritySchema.safeParse(row.priority).data ?? null,
    }),
  };
}

/** The container of the screen (Behavior 8): the sheet of a phone, an overlay panel, or the side panel of a wide window. */
export type ItemContainer = 'sheet' | 'overlay' | 'panel';

const CONTAINERS: Readonly<Record<WindowClass, ItemContainer>> = {
  compact: 'sheet',
  medium: 'overlay',
  expanded: 'panel',
};

export const containerOf = (windowClass: WindowClass): ItemContainer => CONTAINERS[windowClass];

/** The width of the overlay panel (600–1023 px) and of the side panel (≥ 1024 px). */
export const PANEL_WIDTH = 420;

/** How far down, in dp, a slow drag of the sheet must go before it closes; a flick closes it sooner. */
export const SHEET_CLOSE_DISTANCE = 120;

/** Whether a swipe down that ends here closes the sheet: far enough, or fast enough downwards after a start. */
export const sheetClosesAfter = (dy: number, vy: number): boolean =>
  dy > SHEET_CLOSE_DISTANCE || (dy > 24 && vy > 0.8);

/** Every status in the order of the table of Behavior 3. */
const STATUS_ORDER: readonly ItemStatus[] = itemStatusSchema.options;

/**
 * The statuses the chip's menu offers: the current one (marked) and those the status machine allows from it. A type
 * without a status (note, idea, event, decision) has none, and so no chip.
 */
export function statusChoices({ type, status }: Pick<ItemFacts, 'type' | 'status'>): ItemStatus[] {
  if (!hasStatus(type) || status === null) return [];
  return STATUS_ORDER.filter((to) => to === status || canTransition(type, status, to));
}

/** 1 to 4, then none (Behavior 4). */
export const PRIORITY_CHOICES: readonly (ItemPriority | null)[] = [...ITEM_PRIORITIES, null];

/**
 * What the header checkbox does (Behavior 8 "Complete and reopen"): tasks and follow-ups only. A closed item reopens
 * (`status='todo'`, the same command as the status chip); an open one completes. Null: the type has no checkbox.
 */
export function checkboxOf({ type, status }: Pick<ItemFacts, 'type' | 'status'>): {
  isChecked: boolean;
  action: 'complete' | 'reopen';
} | null {
  if (!hasStatus(type) || status === null) return null;
  return {
    isChecked: status === 'done',
    action: isClosedStatus(status) ? 'reopen' : 'complete',
  };
}

/**
 * The tags the menu offers for an item of `workspaceId`: the tenant-wide ones and those of its own workspace (Behavior 5:
 * a workspace tag sits only on items of its workspace). Sorted by name in the language of the reader.
 */
export function fittingTags(
  tags: readonly TagRow[],
  workspaceId: string,
  locale: string,
): TagRow[] {
  const collator = new Intl.Collator(locale, { sensitivity: 'base', numeric: true });
  return tags
    .filter((tag) => tag.workspace_id === null || tag.workspace_id === workspaceId)
    .sort((a, b) => collator.compare(a.name, b.name) || a.id.localeCompare(b.id));
}

/** The tags on the item, by name, each with the link that `tags.remove` takes. Links to deleted tags are left out. */
export function appliedTags(
  links: readonly ItemTagRow[],
  tags: readonly TagRow[],
  itemId: string,
  locale: string,
): (TagRow & { linkId: string })[] {
  const byId = new Map(tags.map((tag) => [tag.id, tag]));
  const collator = new Intl.Collator(locale, { sensitivity: 'base', numeric: true });
  return links
    .filter((link) => link.item_id === itemId)
    .flatMap((link) => {
      const tag = byId.get(link.tag_id);
      return tag ? [{ ...tag, linkId: link.id }] : [];
    })
    .sort((a, b) => collator.compare(a.name, b.name) || a.id.localeCompare(b.id));
}

/** A live row of a lookup by id: `useQuery` of a fake or a stale cache may hand out more than the one asked for. */
export function liveRowOf<Row extends { id: string; deleted_at?: string | null }>(
  rows: readonly Row[],
  id: string | null,
): Row | undefined {
  if (id === null) return undefined;
  const row = rows.find((one) => one.id === id);
  return row && (row.deleted_at ?? null) === null ? row : undefined;
}

/** How long a connected device may wait for an item it does not have yet, before it says the item is not here. */
export const MISSING_GRACE_MS = 5000;

/**
 * What the screen shows while the item is not on the device. A link to an item made a moment ago on another device
 * arrives before the item, so a device that syncs waits: while it connects or downloads, until a download ends after
 * the screen opened, and at most `MISSING_GRACE_MS`. A device that the sync indicator calls offline (no stream, or a
 * connection that failed and is tried again) gets nothing more soon: the item is not here at once, and the offline
 * banner says why it may be. The screen keeps that answer (`useMissingState`); the item replaces it if it comes.
 */
export function missingItemState(
  sync: {
    connected: boolean;
    connecting: boolean;
    downloading: boolean;
    /** The last download or attempt to connect failed, and PowerSync will try again. */
    downloadFailed: boolean;
    /** The end of the last complete download, as an ISO time. */
    lastSyncedAt: string | undefined;
  },
  /** When the screen opened, in ms. */
  openedAt: number,
  now: number,
): 'loading' | 'missing' {
  // As the indicator (syncIndicator of @dawwen/sync): connecting again after a failure is offline.
  if (!sync.connected && (!sync.connecting || sync.downloadFailed)) return 'missing';
  if (now - openedAt >= MISSING_GRACE_MS) return 'missing';
  if (sync.downloading || sync.connecting) return 'loading';
  const synced = sync.lastSyncedAt === undefined ? Number.NaN : Date.parse(sync.lastSyncedAt);
  return synced >= openedAt ? 'missing' : 'loading';
}

/** What a key does while the item screen is open on web or desktop (Behavior 7 and 8). */
export type ItemKeyAction =
  | { kind: 'priority'; priority: ItemPriority }
  | { kind: 'menu'; menu: 'status' | 'tags' }
  | { kind: 'close' };

/**
 * The keys of Behavior 7: `1`–`4` set the priority, `s` opens the status menu, `t` the tags; `Esc` closes the screen
 * (Behavior 8). `p` (project) and `d`/`r`/`Mod+Enter` come with their pickers and the shortcut registry (T4.2-19,
 * T4.7-15), which adopts these bindings as they are. Keys by place, not letter: the Arabic layout gives «ب» on S.
 */
export const ITEM_KEYS: readonly { binding: KeyBinding; action: ItemKeyAction }[] = [
  ...ITEM_PRIORITIES.map((priority) => ({
    binding: { code: `Digit${priority}`, on: ['web', 'desktop'] } as const satisfies KeyBinding,
    action: { kind: 'priority', priority } as const,
  })),
  { binding: { code: 'KeyS', on: ['web', 'desktop'] }, action: { kind: 'menu', menu: 'status' } },
  { binding: { code: 'KeyT', on: ['web', 'desktop'] }, action: { kind: 'menu', menu: 'tags' } },
  { binding: { code: 'Escape', on: ['web', 'desktop'] }, action: { kind: 'close' } },
];

/** The action of a pressed key, if it is one of `ITEM_KEYS`. Keys typed into a field are the field's (`matchesKeys`). */
export function itemKeyActionOf(
  event: PressedKey,
  where: { place: ShortcutPlace; isMac: boolean },
): ItemKeyAction | undefined {
  return ITEM_KEYS.find(({ binding }) => matchesKeys(event, binding, where))?.action;
}
