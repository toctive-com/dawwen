// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { createMemoryBench } from '../../test/memory-repo.js';
import { executeCommand } from '../commands/execute.js';
import { ITEM_TITLE_MAX } from '../items.js';
import { createItem } from '../items/create.js';
import { createTag } from '../tags/commands.js';
import { autocompleteEntities, buildAutocompleteIndex } from './autocomplete.js';
import { captureProvenanceOf, createCapture } from './commands.js';
import { parseInlineTokens } from './inline-tokens.js';
import { noteText, personOfHandle, quickCaptureSave, type PlainNoteScope } from './save.js';

const now = new Date('2026-12-31T09:00:00.000Z');
const ids = () => {
  let n = 0;
  return () => `01900000-0000-7000-8000-0000000e${(n += 1).toString(16).padStart(4, '0')}`;
};

const WORKSPACE = '01900000-0000-7000-8000-00000000e001';
const OFFICE = '01900000-0000-7000-8000-00000000e002';
const HASSAN = '01900000-0000-7000-8000-00000000e003';
const HASSAN_TOO = '01900000-0000-7000-8000-00000000e004';

function scopeOf(people: { id: string; display_name: string }[] = []): PlainNoteScope {
  return {
    tags: [{ id: OFFICE, workspace_id: WORKSPACE, name: 'مكتب' }],
    index: buildAutocompleteIndex(
      autocompleteEntities({
        people: people.map((person) => ({
          ...person,
          name_alt: null,
          last_interaction_at: null,
        })),
        personWorkspaces: [],
        tags: [],
        workspaces: [],
        aliases: people.map(({ id }) => ({
          entity_type: 'person',
          entity_id: id,
          alias: '7assan',
          expires_at: null,
        })),
        now: now.getTime(),
      }),
    ),
  };
}

describe('the save of "افهمها" [T1.3-04]', () => {
  test('is one capture of the text verbatim, with the pill as a hint', () => {
    const text = 'ana lazem a3mel follow up m3 7assan #مورّدين !1';
    expect(
      quickCaptureSave({ text, mode: 'ai', isExternal: false, workspaceId: null }, scopeOf(), {
        now,
        newId: ids(),
      }),
    ).toEqual({
      kind: 'capture',
      capture: {
        id: '01900000-0000-7000-8000-0000000e0001',
        source: 'app_text',
        kind: 'text',
        recorded_at: now.toISOString(),
        raw_text: text,
        workspace_hint_id: null,
      },
    });
  });

  test('[F1.3-AC5] puts someone else’s words in an external part, which capture.create takes', async () => {
    const text = '[12/18/26, 9:41 PM] حسن: ابعتلي الفاتورة';
    const save = quickCaptureSave(
      { text, mode: 'ai', isExternal: true, workspaceId: WORKSPACE },
      scopeOf(),
      { now, newId: ids() },
    );
    if (save.kind !== 'capture') throw new Error('A capture');
    expect(save.capture).not.toHaveProperty('raw_text');
    expect(save.capture.parts).toEqual([{ ix: 0, role: 'external', text }]);
    const bench = createMemoryBench();
    await bench.transact(async (repo) => {
      await repo.insert('workspaces', {
        id: WORKSPACE,
        name: 'شخصي',
        kind: 'personal',
        sort_key: 'a0',
      });
      await executeCommand(createCapture, save.capture, {
        repo,
        session: bench.session,
        now,
      });
    });
    expect(await bench.transact((repo) => repo.get('captures', save.capture.id))).toMatchObject({
      raw_text: null,
      parts: [{ ix: 0, role: 'external', text }],
      workspace_hint_id: WORKSPACE,
    });
    // What the server derives on apply (packages/db effects), and the device shows before the sync.
    expect(captureProvenanceOf(null, save.capture.parts)).toBe('external');
  });
});

describe('the save of "ملاحظة بس" [T1.3-04]', () => {
  test('[F1.3-AC1] takes the tokens out of the title into the fields of the note', () => {
    const save = quickCaptureSave(
      {
        text: 'اشتري ورق طباعة #مكتب #ورق !2 @7assan',
        mode: 'plain',
        isExternal: false,
        workspaceId: WORKSPACE,
      },
      scopeOf([{ id: HASSAN, display_name: 'حسن' }]),
      { now, newId: ids() },
    );
    expect(save).toEqual({
      kind: 'note',
      // «ورق» is new: made first, in the note's workspace.
      createTags: [
        { id: '01900000-0000-7000-8000-0000000e0002', workspace_id: WORKSPACE, name: 'ورق' },
      ],
      note: {
        id: '01900000-0000-7000-8000-0000000e0001',
        workspace_id: WORKSPACE,
        type: 'note',
        title: 'اشتري ورق طباعة',
        body: '',
        priority: 2,
        tag_ids: [OFFICE, '01900000-0000-7000-8000-0000000e0002'],
        person_ids: [HASSAN],
        sort_key: 'a0',
      },
    });
  });

  test('[F1.3-AC5] keeps the external toggle on a plain note, for the server to mark its text', () => {
    const input = { text: 'السعر هيزيد في مارس', mode: 'plain', workspaceId: WORKSPACE } as const;
    const external = quickCaptureSave({ ...input, isExternal: true }, scopeOf(), {
      now,
      newId: ids(),
    });
    const own = quickCaptureSave({ ...input, isExternal: false }, scopeOf(), { now, newId: ids() });
    if (external.kind !== 'note' || own.kind !== 'note') throw new Error('Notes');
    expect(external.note.external).toBe(true);
    expect(own.note).not.toHaveProperty('external');
  });

  test('keeps an @handle that no person, or more than one, has in the text', () => {
    const scope = scopeOf([
      { id: HASSAN, display_name: 'حسن' },
      { id: HASSAN_TOO, display_name: 'حسن' },
    ]);
    const save = quickCaptureSave(
      { text: 'كلم @7assan و @Mona', mode: 'plain', isExternal: false, workspaceId: WORKSPACE },
      scope,
      { now, newId: ids() },
    );
    if (save.kind !== 'note') throw new Error('A note');
    expect(save.note.title).toBe('كلم @7assan و @Mona');
    expect(save.note).not.toHaveProperty('person_ids');
    expect(save.note).not.toHaveProperty('tag_ids');
    expect(save.note).not.toHaveProperty('priority');
  });

  test('stays offline-ready: the commands run in order on a device Repo', async () => {
    const save = quickCaptureSave(
      {
        text: 'جرد آخر الشهر #جرد\nالرفوف كلها',
        mode: 'plain',
        isExternal: false,
        workspaceId: WORKSPACE,
      },
      scopeOf(),
      { now, newId: ids() },
    );
    if (save.kind !== 'note') throw new Error('A note');
    const bench = createMemoryBench();
    await bench.transact(async (repo) => {
      await repo.insert('workspaces', {
        id: WORKSPACE,
        name: 'شخصي',
        kind: 'personal',
        sort_key: 'a0',
      });
      const environment = { repo, session: bench.session, now };
      for (const tag of save.createTags) {
        await executeCommand(createTag, tag, environment);
      }
      await executeCommand(createItem, save.note, environment);
    });
    const [item, links] = await bench.transact((repo) =>
      Promise.all([
        repo.get('items', save.note.id),
        repo.find('item_tags', { item_id: save.note.id }),
      ]),
    );
    expect(item).toMatchObject({ title: 'جرد آخر الشهر', body: 'الرفوف كلها', type: 'note' });
    expect(links).toHaveLength(1);
  });

  test('refuses to plan a note without its workspace', () => {
    expect(() =>
      quickCaptureSave(
        { text: 'فكرة', mode: 'plain', isExternal: false, workspaceId: null },
        scopeOf(),
        { now, newId: ids() },
      ),
    ).toThrow(TypeError);
  });
});

describe('noteText', () => {
  const tokensOf = (text: string) => parseInlineTokens(text).tokens;

  test.each<[string, string, { title: string; body: string }]>([
    ['one line', 'كلم المحاسب', { title: 'كلم المحاسب', body: '' }],
    [
      'the first line with text',
      '\n\n  الفاتورة  \nرقم الحساب\n\nالبنك\n',
      { title: 'الفاتورة', body: 'رقم الحساب\n\nالبنك' },
    ],
    ['tokens out, one space left', 'كلم #مكتب المحاسب !1', { title: 'كلم المحاسب', body: '' }],
    ['tokens only: the text as typed', '#مكتب !1', { title: '#مكتب !1', body: '' }],
    ['tokens on later lines too', 'الجرد\nالرفوف #مخزن', { title: 'الجرد', body: 'الرفوف' }],
  ])('%s', (_what, text, expected) => {
    expect(noteText(text, tokensOf(text))).toEqual(expected);
  });

  test('stays linear on a long run of newlines', () => {
    const text = `كلم المحاسب${'\n'.repeat(100_000)}الفاتورة${'\n'.repeat(100_000)}`;
    const started = Date.now();
    expect(noteText(text, [])).toEqual({ title: 'كلم المحاسب', body: 'الفاتورة' });
    expect(noteText('\n'.repeat(100_000), [])).toEqual({ title: '', body: '' });
    expect(Date.now() - started).toBeLessThan(500);
  });

  test('a first line longer than a title goes on in the body', () => {
    const line = 'ا'.repeat(ITEM_TITLE_MAX + 3);
    expect(noteText(`${line}\nبعده`, [])).toEqual({
      title: 'ا'.repeat(ITEM_TITLE_MAX),
      body: 'ااا\nبعده',
    });
  });
});

describe('personOfHandle', () => {
  test('finds the one person whose whole name or alias it is, and no one on a prefix', () => {
    const { index } = scopeOf([{ id: HASSAN, display_name: 'حسن' }]);
    expect(personOfHandle(index, '7assan', null)).toBe(HASSAN);
    expect(personOfHandle(index, 'حسن', WORKSPACE)).toBe(HASSAN);
    expect(personOfHandle(index, 'حس', null)).toBeNull();
  });
});
