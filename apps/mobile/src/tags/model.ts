// SPDX-License-Identifier: AGPL-3.0-only
// What the tag manager shows and plans (E4 F4.2 Behavior 5, T4.2-09), as pure functions of the rows the device has
// synced: the tags in their scopes with the count of items of each, the tags a tag may be merged into, the preview of a
// merge, a name that is taken, and the commands that undo a merge or a delete. The screen reads the rows with `useQuery`;
// these functions decide, so they are tested without a screen.
import { isBulkTagMerge, normalizeArabic } from '@dawwen/core';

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

/** One command of an undo, in the order it runs. */
export type UndoStep =
  | { command: 'tags.restore'; args: { id: string } }
  | { command: 'tags.apply'; args: { link_id: string } }
  | { command: 'tags.remove'; args: { item_id: string; tag_id: string } };

/**
 * What undoes a merge of `from` into `into`, from the links before it: the links that the merge put on `into` come off
 * (not those that were there already), `from` comes back, and then its own links. The tag comes back before its links,
 * which `tags.apply` checks (02 §5.4: the inverses of the group, last first).
 */
export function undoMergeOf(links: readonly TagLinkRow[], from: string, into: string): UndoStep[] {
  const own = links.filter((link) => link.tag_id === from);
  const kept = new Set(links.filter((link) => link.tag_id === into).map((link) => link.item_id));
  const added = [...new Set(own.map((link) => link.item_id))].filter((id) => !kept.has(id));
  return [
    ...added.map((item_id): UndoStep => ({
      command: 'tags.remove',
      args: { item_id, tag_id: into },
    })),
    { command: 'tags.restore', args: { id: from } },
    ...own.map((link): UndoStep => ({ command: 'tags.apply', args: { link_id: link.id } })),
  ];
}

/** What undoes a delete of `tag`: the tag, then each link it had. */
export const undoDeleteOf = (links: readonly TagLinkRow[], tag: string): UndoStep[] => [
  { command: 'tags.restore', args: { id: tag } },
  ...links
    .filter((link) => link.tag_id === tag)
    .map((link): UndoStep => ({ command: 'tags.apply', args: { link_id: link.id } })),
];
