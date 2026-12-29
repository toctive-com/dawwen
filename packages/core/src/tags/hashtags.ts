// SPDX-License-Identifier: AGPL-3.0-only
// Typed hashtags of a text capture become tags (E4 F4.2 Behavior 5, F4.2-AC4): `#ضرايب` finds the tag of that name, or
// makes it. The tokens come from `parseInlineTokens` (F1.3), so the quick-capture chips and the filing read the same
// tags; this file only decides which tag each name is. Pure: the caller gives the live tags and issues the commands.
import { parseInlineTokens } from '../capture/inline-tokens.js';
import { PLACE_NAME_MAX } from '../items.js';
import { normalizeArabic } from '../text/normalize.js';

/** A live tag as a device holds it (`tags`, deleted ones left out by the caller or by `deleted_at`). */
export interface KnownTag {
  id: string;
  workspace_id: string | null;
  name: string;
  deleted_at?: string | null;
}

/** The arguments of a `tags.create` for a name that no tag has yet. */
export interface NewTag {
  id: string;
  workspace_id: string | null;
  name: string;
}

export interface HashtagTags {
  /** The tags of the item, in the order typed: each one a `tags.apply` after the creates. */
  tagIds: string[];
  /** The tags to make first, with `tags.create`. */
  create: NewTag[];
}

export interface HashtagScope {
  /** The workspace that the item is filed in. NULL: none yet, so only tenant-wide tags are used and made. */
  workspaceId: string | null;
  tags: readonly KnownTag[];
  /** A new id for each tag to make (UUIDv7 of the device). */
  newId: () => string;
}

/**
 * The tags of hashtag names. A name finds a tag of the item's workspace first, then a tenant-wide one, compared after
 * `normalizeArabic` ("#مورّدين" is «موردين»); a name that none has becomes a tag of that workspace, or a tenant-wide one
 * without a workspace (F4.2 Behavior 5). A name longer than a tag name may be is no tag; the text keeps it.
 */
export function tagsOfHashtags(names: readonly string[], scope: HashtagScope): HashtagTags {
  const live = scope.tags.filter((tag) => (tag.deleted_at ?? null) === null);
  const find = (norm: string, workspaceId: string | null) =>
    live.find((tag) => tag.workspace_id === workspaceId && normalizeArabic(tag.name) === norm);
  const result: HashtagTags = { tagIds: [], create: [] };
  const seen = new Set<string>();
  for (const name of names) {
    const norm = normalizeArabic(name);
    if (norm === '' || [...name].length > PLACE_NAME_MAX || seen.has(norm)) continue;
    seen.add(norm);
    const known =
      (scope.workspaceId === null ? undefined : find(norm, scope.workspaceId)) ?? find(norm, null);
    if (known) {
      result.tagIds.push(known.id);
      continue;
    }
    const tag = { id: scope.newId(), workspace_id: scope.workspaceId, name };
    result.create.push(tag);
    result.tagIds.push(tag.id);
  }
  return result;
}

/** The tags of the hashtags typed in a capture's text: "كلم المحاسب #ضرايب" gives «ضرايب». */
export const tagsOfText = (text: string, scope: HashtagScope): HashtagTags =>
  tagsOfHashtags(parseInlineTokens(text).tags, scope);
