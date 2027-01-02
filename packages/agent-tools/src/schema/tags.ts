// SPDX-License-Identifier: AGPL-3.0-only
// The tag tools of the agent, client half (E3 F3.2 Behavior 2 rows `tags.apply` / `tags.remove`, E4 F4.2 Behavior 5,
// T4.2-11). A tag is named as the owner says it, like a typed hashtag: `tags.apply` finds the tag of the item's
// business, then a tenant-wide one, and makes one in the item's business when there is none (`tagsOfHashtags`).
import { tagNameSchema } from '@dawwen/core';
import { z } from 'zod';
import { defineToolSchema } from './define.js';
import { handleOf } from './handle.js';
import { bulkAbove, distinctCount } from './risk.js';

/** The most items one tag call changes. More than `BULK_THRESHOLD` of them is bulk. */
export const TAG_ITEMS_MAX = 50;

const input = z.strictObject({
  item_ids: z.array(handleOf('item')).min(1).max(TAG_ITEMS_MAX),
  tag: tagNameSchema.describe('The tag name as the owner said it, without #'),
});

export const applyTagSchema = defineToolSchema({
  name: 'tags.apply',
  description:
    "Tag items. The tag is found by name in each item's business or across all of them, and made in the item's " +
    'business when there is none. e.g. «حط وسم ضرايب على التاسكات دي»',
  input,
  tier: 'write',
  risk: ({ item_ids }) => bulkAbove(distinctCount(item_ids)),
  describe: ({ item_ids, tag }, { t }) =>
    t('tools.tags.apply', { count: distinctCount(item_ids), tag: tagNameOf(tag) }),
  scope: 'workspace',
  owner: 'F4.2',
  milestone: 'M2',
});

export const removeTagSchema = defineToolSchema({
  name: 'tags.remove',
  description:
    'Take a tag off items. The tag stays for other items. e.g. «شيل وسم موردين من التاسك ده»',
  input,
  tier: 'write',
  risk: ({ item_ids }) => bulkAbove(distinctCount(item_ids)),
  describe: ({ item_ids, tag }, { t }) =>
    t('tools.tags.remove', { count: distinctCount(item_ids), tag: tagNameOf(tag) }),
  scope: 'workspace',
  owner: 'F4.2',
  milestone: 'M2',
});

/** The name without the `#` a model may copy from the owner's text. */
export const tagNameOf = (tag: string): string => tag.replace(/^#+/u, '').trim();

export const TAG_TOOL_SCHEMAS = [applyTagSchema, removeTagSchema] as const;
