// SPDX-License-Identifier: AGPL-3.0-only
// What the merge screen (E4 F4.4 Behavior 6, T4.4-08) shows and sends, without rendering: the fields to choose, the
// `patch`, the counts of what moves, and the undo from what `people.merge` recorded.
import type { Change } from '@dawwen/core';
import type { AliasRow, PersonDetailRow } from '../src/people/directory';
import {
  fieldChoicesOf,
  mergeArgsOf,
  mergePreviewOf,
  mergeUndoSteps,
  valueOf,
} from '../src/people/merge-model';

const HASSAN = '01900000-0000-7000-8000-0000000000a1';
const HASSAN_2 = '01900000-0000-7000-8000-0000000000a2';
const NOW = Date.parse('2027-01-02T10:00:00Z');

const person = (id: string, fields: Partial<PersonDetailRow>): PersonDetailRow => ({
  id,
  display_name: 'حسن',
  name_alt: null,
  relationship: 'other',
  notes: null,
  last_interaction_at: null,
  phone_e164: null,
  email: null,
  wa_id: null,
  ...fields,
});

const kept = person(HASSAN, {
  display_name: 'حسن',
  name_alt: 'Hassan',
  relationship: 'staff',
  notes: 'بيستلم البضاعة الصبح.',
});
const other = person(HASSAN_2, {
  display_name: 'حسن المخزن',
  name_alt: 'Hassan',
  relationship: 'supplier',
  phone_e164: '+201012345678',
  email: '  ',
});

const alias = (entity_id: string, name: string, norm: string, fields: Partial<AliasRow> = {}) => ({
  entity_id,
  alias: name,
  alias_norm: norm,
  source: 'user',
  expires_at: null,
  ...fields,
});

describe('field choices', () => {
  test('only fields where the one that goes has a different value are offered', () => {
    const choices = fieldChoicesOf(kept, other, {});
    expect(choices.map((choice) => choice.field)).toEqual([
      'display_name',
      'phone_e164',
      'relationship',
    ]);
  });

  test('by default the one that stays keeps its value, and takes the other value where it has none', () => {
    const choices = fieldChoicesOf(kept, other, {});
    expect(choices.map(({ field, takesOther }) => [field, takesOther])).toEqual([
      ['display_name', false],
      ['phone_e164', true],
      ['relationship', false],
    ]);
  });

  test('a choice by person id wins over the default, either way', () => {
    const choices = fieldChoicesOf(kept, other, {
      display_name: HASSAN_2,
      phone_e164: HASSAN,
    });
    expect(choices.find((c) => c.field === 'display_name')?.takesOther).toBe(true);
    expect(choices.find((c) => c.field === 'phone_e164')?.takesOther).toBe(false);
  });

  test('empty text is no value, and an unknown relationship is "other"', () => {
    expect(valueOf(other, 'email')).toBeNull();
    expect(valueOf(person(HASSAN, { relationship: 'cousin' }), 'relationship')).toBe('other');
  });

  test('two people with the same fields have nothing to choose', () => {
    expect(fieldChoicesOf(kept, { ...kept, id: HASSAN_2 }, {})).toEqual([]);
  });
});

describe('the arguments of people.merge', () => {
  test('the patch has only the fields taken from the one that goes', () => {
    const choices = fieldChoicesOf(kept, other, { relationship: HASSAN_2 });
    expect(mergeArgsOf(kept, other, choices)).toEqual({
      into: HASSAN,
      ids: [HASSAN_2],
      patch: { phone_e164: '+201012345678', relationship: 'supplier' },
    });
  });

  test('keeping every value of the one that stays sends no patch', () => {
    const choices = fieldChoicesOf(kept, other, { phone_e164: HASSAN });
    expect(mergeArgsOf(kept, other, choices)).toEqual({ into: HASSAN, ids: [HASSAN_2] });
  });
});

describe('the preview of what moves', () => {
  const preview = (fields: Partial<Parameters<typeof mergePreviewOf>[0]> = {}) =>
    mergePreviewOf({
      kept,
      other,
      links: [],
      aliases: [],
      facts: [],
      workspaceLinks: [],
      now: NOW,
      ...fields,
    });

  test('counts the items of the one that goes, and those both are on already', () => {
    const result = preview({
      links: [
        { item_id: 'i1', person_id: HASSAN_2, role: 'waiting_on' },
        { item_id: 'i1', person_id: HASSAN_2, role: 'mentioned' },
        { item_id: 'i2', person_id: HASSAN_2, role: 'requester' },
        { item_id: 'i2', person_id: HASSAN, role: 'mentioned' },
        { item_id: 'i3', person_id: HASSAN, role: 'assignee' },
      ],
    });
    expect(result.items).toBe(2);
    expect(result.sharedItems).toBe(1);
  });

  test('lists the names the one that stays is not called by yet, in any spelling that folds the same', () => {
    const result = preview({
      aliases: [
        alias(HASSAN, 'الواد حسن', 'حسن'),
        alias(HASSAN_2, '7assan', 'حasan'),
        alias(HASSAN_2, 'Hassan', 'hasan'),
        alias(HASSAN_2, 'حسونة', 'حسونه'),
        alias(HASSAN_2, 'Hassouna', 'hasona', { source: 'pipeline' }),
        alias(HASSAN_2, 'حسن القديم', 'حسن القديم', { expires_at: '2026-12-01T00:00:00Z' }),
      ],
    });
    // "Hassan" is the other spelling of both; a generated variant and an expired name are not shown.
    expect(result.names).toEqual(['حسن المخزن', '7assan', 'حسونة']);
  });

  test('counts the facts about the one that goes that are not rejected, and the businesses new to the one that stays', () => {
    const result = preview({
      facts: [
        { subject_id: HASSAN_2, status: 'accepted' },
        { subject_id: HASSAN_2, status: 'suggested' },
        { subject_id: HASSAN_2, status: 'rejected' },
        { subject_id: HASSAN, status: 'accepted' },
      ],
      workspaceLinks: [
        { person_id: HASSAN_2, workspace_id: 'w-kitchen', role_title: null },
        { person_id: HASSAN_2, workspace_id: 'w-studio', role_title: 'محاسب' },
        { person_id: HASSAN, workspace_id: 'w-kitchen', role_title: 'مدير المخزن' },
      ],
    });
    expect(result.facts).toBe(2);
    expect(result.businesses).toBe(1);
  });
});

describe('the undo', () => {
  const at = '2027-01-02T10:00:00.000Z';
  const change = (
    entity_type: string,
    entity_id: string,
    before: Change['before'],
    after: Change['after'],
  ): Change => ({ entity_type, entity_id, before, after });

  test('[F4.4-AC3] the unmerge goes first with the fields, and every link step waits for the person to be back', () => {
    const changes = [
      change('item_people', 'old-link', { deleted_at: null }, { deleted_at: at }),
      change('item_people', 'new-link', null, {
        item_id: 'i1',
        person_id: HASSAN,
        role: 'mentioned',
      }),
      change(
        'person_workspaces',
        'old-ws',
        { deleted_at: null, role_title: 'محاسب' },
        { deleted_at: at },
      ),
      change('person_workspaces', 'new-ws', null, { person_id: HASSAN, workspace_id: 'w-studio' }),
      change('people', HASSAN_2, { deleted_at: null }, { deleted_at: at }),
      change('people', HASSAN, { relationship: 'staff' }, { relationship: 'supplier' }),
    ];
    // A refused unmerge (E_PERSON_MERGED) refuses the fields with it, and the guarded link steps then change nothing.
    const guard = { if_people_live: [HASSAN_2] };
    expect(mergeUndoSteps(changes)).toEqual([
      {
        name: 'people.unmerge',
        args: { id: HASSAN_2, restore_into: { id: HASSAN, patch: { relationship: 'staff' } } },
      },
      { name: 'people.unlinkWorkspace', args: { link_id: 'new-ws', ...guard } },
      { name: 'people.linkWorkspace', args: { link_id: 'old-ws', role_title: 'محاسب', ...guard } },
      { name: 'people.removeItemLinks', args: { link_ids: ['new-link'], ...guard } },
      { name: 'people.relinkItem', args: { link_id: 'old-link', ...guard } },
    ]);
  });

  test('without chosen fields the unmerge carries none', () => {
    expect(
      mergeUndoSteps([change('people', HASSAN_2, { deleted_at: null }, { deleted_at: at })]),
    ).toEqual([{ name: 'people.unmerge', args: { id: HASSAN_2 } }]);
  });
});
