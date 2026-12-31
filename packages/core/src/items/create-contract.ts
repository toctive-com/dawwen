// SPDX-License-Identifier: AGPL-3.0-only
// The runs of `items.create` (T1.3-04) for COMMAND_RUNS: what every Repo must change for it, the memory one, SQLite on
// devices and Postgres. `commands/contract.ts` takes them.
import type { Row } from '../commands/repo.js';

// The shape of `commands/contract.ts`, written out: that file imports this one.
type Run =
  | { name: string; given: string; row: Row & { id: string } }
  | { name: string; command?: string; args: Row; after?: Row[] };

/** Fixed ids, because the runs are recorded for old clients. */
const IDS = {
  workspace: '01900000-0000-7000-8000-00000000d401',
  otherWorkspace: '01900000-0000-7000-8000-00000000d402',
  tag: '01900000-0000-7000-8000-00000000d403',
  otherTag: '01900000-0000-7000-8000-00000000d404',
  person: '01900000-0000-7000-8000-00000000d405',
  gone: '01900000-0000-7000-8000-00000000d406',
  note: '01900000-0000-7000-8000-00000000d407',
  plain: '01900000-0000-7000-8000-00000000d408',
  refused: '01900000-0000-7000-8000-00000000d409',
  external: '01900000-0000-7000-8000-00000000d40a',
};
const earlier = '2026-12-18T08:00:00.000Z';

export const itemCreateRuns = (moment: string): Readonly<Record<string, readonly Run[]>> => ({
  'items.create': [
    {
      name: 'holds a workspace',
      given: 'workspaces',
      row: { id: IDS.workspace, name: 'مكتب التصميم', kind: 'business', sort_key: 'd4' },
    },
    {
      name: 'holds another workspace',
      given: 'workspaces',
      row: { id: IDS.otherWorkspace, name: 'مخزن الدهانات', kind: 'business', sort_key: 'd5' },
    },
    {
      name: 'holds a person',
      given: 'people',
      row: { id: IDS.person, display_name: 'حسن' },
    },
    {
      name: 'holds a deleted person',
      given: 'people',
      row: { id: IDS.gone, display_name: 'كريم', deleted_at: earlier },
    },
    {
      name: 'starts from a tag of the workspace',
      command: 'tags.create',
      args: { id: IDS.tag, name: 'مكتب', workspace_id: IDS.workspace },
      after: [{ name: 'مكتب', workspace_id: IDS.workspace }],
    },
    {
      name: 'and a tag of another workspace',
      command: 'tags.create',
      args: { id: IDS.otherTag, name: 'جرد', workspace_id: IDS.otherWorkspace },
      after: [{ name: 'جرد', workspace_id: IDS.otherWorkspace }],
    },
    {
      name: 'makes a note with its typed tag, person and priority, each locked; drops what does not fit',
      args: {
        // Upper case, as some platforms write a UUID: the rows take it in lower case.
        id: IDS.note.toUpperCase(),
        workspace_id: IDS.workspace,
        type: 'note',
        title: ' اشتري ورق طباعة ',
        body: 'من المكتبة',
        priority: 2,
        tag_ids: [IDS.tag, IDS.otherTag],
        person_ids: [IDS.gone, IDS.person],
        sort_key: 'a0',
      },
      after: [
        {
          workspace_id: IDS.workspace,
          type: 'note',
          title: 'اشتري ورق طباعة',
          body: 'من المكتبة',
          priority: 2,
          sort_key: 'a0',
        },
        { item_id: IDS.note, tag_id: IDS.tag },
        { item_id: IDS.note, person_id: IDS.person, role: 'mentioned' },
        { item_id: IDS.note, field: 'priority', locked_at: moment, locked_by: 'user' },
        { item_id: IDS.note, field: 'tags', locked_at: moment, locked_by: 'user' },
        { item_id: IDS.note, field: 'people', locked_at: moment, locked_by: 'user' },
      ],
    },
    {
      name: 'makes a plain note without tokens, and locks nothing',
      args: { id: IDS.plain, workspace_id: IDS.workspace, type: 'note', title: 'فكرة' },
      after: [
        {
          workspace_id: IDS.workspace,
          type: 'note',
          title: 'فكرة',
          body: '',
          priority: null,
          sort_key: 'a0',
        },
      ],
    },
    {
      // The server marks the title and body as external text; a device writes no column of the server (effects.ts).
      name: 'takes someone else’s words as a note of the owner, with the external flag for the server',
      args: {
        id: IDS.external,
        workspace_id: IDS.workspace,
        type: 'note',
        title: 'ابعتلي الفاتورة النهارده',
        external: true,
      },
      after: [
        {
          workspace_id: IDS.workspace,
          type: 'note',
          title: 'ابعتلي الفاتورة النهارده',
          body: '',
          priority: null,
          sort_key: 'a0',
        },
      ],
    },
    {
      name: 'refuses an external flag that is no boolean',
      args: {
        id: IDS.refused,
        workspace_id: IDS.workspace,
        type: 'note',
        title: 'كلم حسن',
        external: 'yes',
      },
    },
    {
      name: 'refuses a type that it does not make yet',
      args: { id: IDS.refused, workspace_id: IDS.workspace, type: 'task', title: 'كلم حسن' },
    },
    {
      name: 'refuses an empty title',
      args: { id: IDS.refused, workspace_id: IDS.workspace, type: 'note', title: '  ' },
    },
    {
      name: 'refuses a tag twice',
      args: {
        id: IDS.refused,
        workspace_id: IDS.workspace,
        type: 'note',
        title: 'كلم حسن',
        tag_ids: [IDS.tag, IDS.tag],
      },
    },
    {
      name: 'refuses a column of the server',
      args: {
        id: IDS.refused,
        workspace_id: IDS.workspace,
        type: 'note',
        title: 'كلم حسن',
        provenance: 'user',
      },
    },
  ],
});
