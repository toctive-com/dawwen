// SPDX-License-Identifier: AGPL-3.0-only
// What the tag manager shows and plans (E4 F4.2 Behavior 5, T4.2-09), as pure functions of the rows the device has
// synced: the tags in their scopes with the count of items of each, the tags a tag may be merged into, the preview of a
// merge, a name that is taken, and the commands that undo a merge or a delete. The screen reads the rows with `useQuery`;
// these functions decide, so they are tested without a screen.
import { type Change, type Inverse, isBulkTagMerge, normalizeArabic } from '@dawwen/core';

export interface TagRow {
  id: string;
  /** NULL: tenant-wide. */
  workspace_id: string | null;
  name: string;
}

/** A live link of a tag and an item. `item_live` is 0 when the item is deleted or not on this device. */
export interface TagLinkRow {
  id: string;
  item_id: string;
  tag_id: string;
  item_live: number;
}

/** Live tags; a deleted one is in Recently deleted (F0.5). */
export const TAGS_QUERY =
  'SELECT id, workspace_id, name FROM tags WHERE deleted_at IS NULL ORDER BY name, id';

/**
 * Every live link, with whether its item is live: a merge and a delete take the links of deleted items too, so their
 * undo needs them, but the counts on the screen are of the items the owner can see.
 */
export const TAG_LINKS_QUERY =
  'SELECT item_tags.id, item_tags.item_id, item_tags.tag_id, ' +
  '(items.id IS NOT NULL AND items.deleted_at IS NULL) AS item_live ' +
  'FROM item_tags LEFT JOIN items ON items.id = item_tags.item_id ' +
  'WHERE item_tags.deleted_at IS NULL ORDER BY item_tags.item_id, item_tags.id';

export interface TagEntry {
  tag: TagRow;
  /** Live items that carry it. */
  items: number;
}

export interface TagSection {
  /** NULL: the tenant-wide tags, first. */
  workspaceId: string | null;
  tags: TagEntry[];
}

const byName = (a: TagRow, b: TagRow) =>
  a.name.localeCompare(b.name) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** The live items of a tag. */
export const itemsOf = (links: readonly TagLinkRow[], tagId: string): number =>
  new Set(
    links
      .filter((link) => link.tag_id === tagId && Number(link.item_live) === 1)
      .map((l) => l.item_id),
  ).size;

/**
 * The tags in their scopes: tenant-wide first, then each workspace in the order given (the owner's order). A tag of a
 * workspace that is not given (archived, or not on this device) is not shown: its items are not either.
 */
export function buildTagList(
  tags: readonly TagRow[],
  links: readonly TagLinkRow[],
  workspaceIds: readonly string[],
): TagSection[] {
  const entry = (tag: TagRow): TagEntry => ({ tag, items: itemsOf(links, tag.id) });
  const sections: TagSection[] = [null, ...workspaceIds].map((workspaceId) => ({
    workspaceId,
    tags: tags
      .filter((tag) => tag.workspace_id === workspaceId)
      .sort(byName)
      .map(entry),
  }));
  return sections.filter((section) => section.tags.length > 0);
}

/**
 * The tags `tag` may be merged into (`tags.merge` refuses the others): tenant-wide ones, and those of its own workspace.
 * A tenant-wide tag goes only into another tenant-wide one, since its items may be in any workspace.
 */
export const mergeTargetsOf = (tags: readonly TagRow[], tag: TagRow): TagRow[] =>
  tags
    .filter(
      (other) =>
        other.id !== tag.id &&
        (other.workspace_id === null || other.workspace_id === tag.workspace_id),
    )
    .sort(byName);

/** The live tag of the same scope whose name is the same after `normalizeArabic`, which the Repo would refuse. */
export function sameNameTag(
  tags: readonly TagRow[],
  name: string,
  workspaceId: string | null,
  exceptId?: string,
): TagRow | undefined {
  const normalized = normalizeArabic(name.trim());
  return tags.find(
    (tag) =>
      tag.id !== exceptId &&
      tag.workspace_id === workspaceId &&
      normalizeArabic(tag.name) === normalized,
  );
}

export interface MergePreview {
  /** Live items of the merged tag: they all carry the kept one afterwards. */
  moving: number;
  /** Of those, the items that carry the kept one already: they keep one link. */
  already: number;
  /** Live items that carry the kept tag afterwards. */
  total: number;
  /** More than five items: a `bulk` merge (F4.2 Behavior 5, `isBulkTagMerge`). */
  isBulk: boolean;
}

/** What a merge of `from` into `into` will do, before it is done. */
export function mergePreviewOf(
  links: readonly TagLinkRow[],
  from: string,
  into: string,
): MergePreview {
  const live = links.filter((link) => Number(link.item_live) === 1);
  const moving = new Set(live.filter((l) => l.tag_id === from).map((l) => l.item_id));
  const kept = new Set(live.filter((l) => l.tag_id === into).map((l) => l.item_id));
  const already = [...moving].filter((id) => kept.has(id)).length;
  return {
    moving: moving.size,
    already,
    total: new Set([...moving, ...kept]).size,
    isBulk: isBulkTagMerge(moving.size),
  };
}

/** One command of an undo. */
export type UndoStep =
  | { command: 'tags.restore'; args: { id: string } }
  | { command: 'tags.apply'; args: { link_id: string } }
  | { command: 'tags.remove'; args: { link_id: string } };

/** The rank of a step in an undo: the tag back first, then its links, and links taken off last. */
const RANK: Readonly<Record<UndoStep['command'], number>> = {
  'tags.restore': 0,
  'tags.apply': 1,
  'tags.remove': 2,
};

/**
 * What undoes a merge or a delete, from the changes the command recorded on this device (`local_action_log`) and the
 * command's own `invert` of core (02 §5.4), so the undo takes back exactly what the command did here: a merge takes off
 * only the links of `into` that it added or brought back, never one an item had before.
 *
 * The order is chosen so that an undo that stops halfway never leaves an item with neither tag: the merged tag comes
 * back first (`tags.restore`, which is refused when its name was taken meanwhile), then its links, and only then do the
 * links the merge added come off. The screen stops at the first refusal.
 *
 * What this device recorded is what the command did on this device. A link that another device wrote and this one had
 * not received yet is not in it: the server runs the inverses against its own rows, and such a link stays as it is.
 */
export function undoStepsOf(
  changes: readonly Change[],
  command: { invert?: ((change: Change) => Inverse | null | undefined) | undefined },
): UndoStep[] {
  const steps = changes.flatMap((change): UndoStep[] => {
    const inverse = command.invert?.(change);
    if (!inverse) return [];
    const args = inverse.args as Record<string, string>;
    switch (inverse.name) {
      case 'tags.restore':
        return typeof args['id'] === 'string'
          ? [{ command: 'tags.restore', args: { id: args['id'] } }]
          : [];
      case 'tags.apply':
      case 'tags.remove':
        return typeof args['link_id'] === 'string'
          ? [{ command: inverse.name, args: { link_id: args['link_id'] } }]
          : [];
      default:
        return [];
    }
  });
  // A stable sort: within a rank, the links keep the command's order.
  return steps.sort((a, b) => RANK[a.command] - RANK[b.command]);
}
