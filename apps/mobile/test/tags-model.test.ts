// SPDX-License-Identifier: AGPL-3.0-only
// What the tag manager shows and plans (E4 F4.2 Behavior 5, T4.2-09): the tags in their scopes with their counts, the
// tags a tag may go into, the preview of a merge (F4.2-AC5), a taken name, and the commands that undo a merge or a delete.
import {
  buildTagList,
  itemsOf,
  mergePreviewOf,
  mergeTargetsOf,
  sameNameTag,
  type TagLinkRow,
  type TagRow,
  undoDeleteOf,
  undoMergeOf,
} from '../src/tags/model';

const KITCHEN = 'w-kitchen';
const STUDIO = 'w-studio';

const SUPPLIERS: TagRow = { id: 't-suppliers', workspace_id: null, name: 'موردين' };
const THE_SUPPLIERS: TagRow = { id: 't-the-suppliers', workspace_id: null, name: 'الموردين' };
const TAXES: TagRow = { id: 't-taxes', workspace_id: KITCHEN, name: 'ضرايب' };
const MENU: TagRow = { id: 't-menu', workspace_id: KITCHEN, name: 'منيو' };
const SITE: TagRow = { id: 't-site', workspace_id: STUDIO, name: 'site' };
const TAGS = [SUPPLIERS, THE_SUPPLIERS, TAXES, MENU, SITE];

const link = (id: string, tag_id: string, item_id: string, item_live = 1): TagLinkRow => ({
  id,
  tag_id,
  item_id,
  item_live,
});

const LINKS = [
  link('l1', SUPPLIERS.id, 'i1'),
  link('l2', SUPPLIERS.id, 'i2'),
  link('l3', SUPPLIERS.id, 'i3'),
  // A deleted item: the merge takes its link too, but it is not counted.
  link('l4', SUPPLIERS.id, 'i-gone', 0),
  link('l5', THE_SUPPLIERS.id, 'i3'),
  link('l6', THE_SUPPLIERS.id, 'i4'),
  link('l7', TAXES.id, 'i1'),
];

describe('the list', () => {
  test('tenant-wide tags first, then each workspace in the order given, each by name, with its live items', () => {
    const sections = buildTagList(TAGS, LINKS, [KITCHEN, STUDIO]);
    expect(sections.map((s) => [s.workspaceId, s.tags.map((e) => [e.tag.id, e.items])])).toEqual([
      [
        null,
        [
          [THE_SUPPLIERS.id, 2],
          [SUPPLIERS.id, 3],
        ],
      ],
      [
        KITCHEN,
        [
          [TAXES.id, 1],
          [MENU.id, 0],
        ],
      ],
      [STUDIO, [[SITE.id, 0]]],
    ]);
  });

  test('a scope without tags, and the tags of a workspace not given, are not shown', () => {
    const sections = buildTagList([TAXES, SITE], LINKS, [KITCHEN]);
    expect(sections.map((s) => s.workspaceId)).toEqual([KITCHEN]);
    expect(buildTagList([], LINKS, [KITCHEN])).toEqual([]);
  });

  test('an item counts once, and a deleted one not at all', () => {
    expect(itemsOf([...LINKS, link('l8', SUPPLIERS.id, 'i1')], SUPPLIERS.id)).toBe(3);
  });
});

describe('merge targets', () => {
  test('a tag of a workspace goes into a tenant-wide one or one of its own workspace', () => {
    expect(mergeTargetsOf(TAGS, TAXES).map((t) => t.id)).toEqual([
      THE_SUPPLIERS.id,
      MENU.id,
      SUPPLIERS.id,
    ]);
  });

  test('a tenant-wide tag goes only into another tenant-wide one', () => {
    expect(mergeTargetsOf(TAGS, SUPPLIERS).map((t) => t.id)).toEqual([THE_SUPPLIERS.id]);
  });
});

test('[F4.2-AC5] the preview of a merge counts the items that move, those with both, and the total after', () => {
  expect(mergePreviewOf(LINKS, SUPPLIERS.id, THE_SUPPLIERS.id)).toEqual({
    moving: 3,
    already: 1,
    total: 4,
    isBulk: false,
  });
  const many = Array.from({ length: 6 }, (_, n) => link(`m${n}`, MENU.id, `x${n}`));
  expect(mergePreviewOf(many, MENU.id, TAXES.id)).toMatchObject({ moving: 6, isBulk: true });
  // Five is not a bulk merge yet.
  expect(mergePreviewOf(many.slice(1), MENU.id, TAXES.id).isBulk).toBe(false);
});

test('a name is taken by another live tag of the same scope after normalizeArabic', () => {
  expect(sameNameTag(TAGS, ' مورّدين ', null)?.id).toBe(SUPPLIERS.id);
  expect(sameNameTag(TAGS, 'موردين', null, SUPPLIERS.id)).toBeUndefined();
  // The same name in another scope is another tag's to have.
  expect(sameNameTag(TAGS, 'موردين', KITCHEN)).toBeUndefined();
  // Case is folded too, as the natural key of the Repo folds it.
  expect(sameNameTag(TAGS, 'SITE', STUDIO)?.id).toBe(SITE.id);
});

test('[F4.2-AC5] the undo of a merge takes off the links it added, then restores the tag and its own links', () => {
  expect(undoMergeOf(LINKS, SUPPLIERS.id, THE_SUPPLIERS.id)).toEqual([
    // i3 had the kept tag already: its link stays.
    { command: 'tags.remove', args: { item_id: 'i1', tag_id: THE_SUPPLIERS.id } },
    { command: 'tags.remove', args: { item_id: 'i2', tag_id: THE_SUPPLIERS.id } },
    { command: 'tags.remove', args: { item_id: 'i-gone', tag_id: THE_SUPPLIERS.id } },
    { command: 'tags.restore', args: { id: SUPPLIERS.id } },
    { command: 'tags.apply', args: { link_id: 'l1' } },
    { command: 'tags.apply', args: { link_id: 'l2' } },
    { command: 'tags.apply', args: { link_id: 'l3' } },
    { command: 'tags.apply', args: { link_id: 'l4' } },
  ]);
});

test('the undo of a delete restores the tag, then each of its links', () => {
  expect(undoDeleteOf(LINKS, THE_SUPPLIERS.id)).toEqual([
    { command: 'tags.restore', args: { id: THE_SUPPLIERS.id } },
    { command: 'tags.apply', args: { link_id: 'l5' } },
    { command: 'tags.apply', args: { link_id: 'l6' } },
  ]);
});
