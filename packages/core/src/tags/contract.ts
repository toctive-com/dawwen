// SPDX-License-Identifier: AGPL-3.0-only
// The contract of the tag commands (T4.2-04): their runs for COMMAND_RUNS, and the cases of a merge, a delete and their
// undo, which need items that no offline command makes yet. `commands/contract.ts` takes both, so that every Repo runs
// them: the memory one, SQLite on devices and Postgres.
import type { AnyCommand, Change, Session } from '../commands/define.js';
import { CommandError } from '../commands/errors.js';
import { executeCommand, isSame } from '../commands/execute.js';
import { resolveUpload } from '../commands/registry.js';
import type { Json, Repo, Row } from '../commands/repo.js';
import { applyTag, createTag, deleteTag, itemTagId, mergeTag } from './commands.js';

// The shapes of `commands/contract.ts` that this file needs, written out: that file imports this one.
/** What the cases use of a `ContractBench`. */
interface ContractBench {
  session: Session;
  newId: () => string;
  transact: <T>(work: (repo: Repo) => Promise<T>) => Promise<T>;
}
interface ContractCase {
  name: string;
  run: (bench: ContractBench) => Promise<void>;
}
/** A `GivenRun` and a `CommandRun` of COMMAND_RUNS. */
interface GivenRun {
  name: string;
  given: string;
  row: Row & { id: string };
}
type Run = GivenRun | { name: string; command?: string; args: Json; after?: Row[] };

/** Fixed ids, because the runs are recorded for old clients. One workspace per command, so the runs do not meet. */
const TAGS = {
  createWorkspace: '01900000-0000-7000-8000-00000000c201',
  wide: '01900000-0000-7000-8000-00000000c202',
  inWorkspace: '01900000-0000-7000-8000-00000000c203',
  renamed: '01900000-0000-7000-8000-00000000c204',
  applyWorkspace: '01900000-0000-7000-8000-00000000c205',
  applyItem: '01900000-0000-7000-8000-00000000c206',
  applied: '01900000-0000-7000-8000-00000000c207',
  removeWorkspace: '01900000-0000-7000-8000-00000000c208',
  removeItem: '01900000-0000-7000-8000-00000000c209',
  removed: '01900000-0000-7000-8000-00000000c20a',
  mergeWorkspace: '01900000-0000-7000-8000-00000000c20b',
  mergeFirst: '01900000-0000-7000-8000-00000000c20c',
  mergeSecond: '01900000-0000-7000-8000-00000000c20d',
  merged: '01900000-0000-7000-8000-00000000c20e',
  kept: '01900000-0000-7000-8000-00000000c20f',
  deleteWorkspace: '01900000-0000-7000-8000-00000000c210',
  deleteItem: '01900000-0000-7000-8000-00000000c211',
  deleted: '01900000-0000-7000-8000-00000000c212',
  restored: '01900000-0000-7000-8000-00000000c213',
};

const givenWorkspace = (id: string): GivenRun => ({
  name: 'holds a workspace',
  given: 'workspaces',
  row: { id, name: `Tags ${id}`, kind: 'business', sort_key: 'c0' },
});
const givenItem = (workspaceId: string, id: string): GivenRun => ({
  name: 'holds an item',
  given: 'items',
  row: { id, workspace_id: workspaceId, type: 'note', title: 'كلم المحاسب', sort_key: 'a0' },
});

/** Runs of `tags.create`, then of the tag command, to start from a tag. */
const created = (id: string, name: string, workspace_id: string | null = null) => ({
  name: 'starts from a new tag',
  command: 'tags.create',
  args: { id, name, workspace_id },
  after: [{ name, workspace_id }],
});
const applied = (item_id: string, tag_id: string) => ({
  name: 'puts it on an item',
  command: 'tags.apply',
  args: { item_id, tag_id },
  after: [{ item_id, tag_id }],
});

/** For every tag command: what it must change, given the `now` of the runs. */
export const tagRuns = (moment: string): Readonly<Record<string, readonly Run[]>> => ({
  'tags.create': [
    givenWorkspace(TAGS.createWorkspace),
    {
      name: 'makes a tenant-wide tag with the trimmed name',
      args: { id: TAGS.wide, name: ' ضرايب ', color: 'teal' },
      after: [{ name: 'ضرايب', color: 'teal', workspace_id: null }],
    },
    {
      name: 'makes a tag of the same name in a workspace',
      args: { id: TAGS.inWorkspace, workspace_id: TAGS.createWorkspace, name: 'ضرايب' },
      after: [{ name: 'ضرايب', workspace_id: TAGS.createWorkspace }],
    },
    {
      name: 'refuses a name longer than 60 characters',
      args: { id: TAGS.renamed, name: 'ض'.repeat(61) },
    },
  ],
  'tags.update': [
    created(TAGS.renamed, 'موردين قدام'),
    {
      name: 'renames and recolours it',
      args: { id: TAGS.renamed, patch: { name: 'الموردين القدام', color: 'blue' } },
      after: [{ name: 'الموردين القدام', color: 'blue' }],
    },
    {
      name: 'changes nothing the second time',
      args: { id: TAGS.renamed, patch: { name: 'الموردين القدام' } },
      after: [],
    },
    { name: 'refuses an empty patch', args: { id: TAGS.renamed, patch: {} } },
  ],
  'tags.apply': [
    givenWorkspace(TAGS.applyWorkspace),
    givenItem(TAGS.applyWorkspace, TAGS.applyItem),
    created(TAGS.applied, 'فواتير', TAGS.applyWorkspace),
    {
      name: 'links the item and the tag',
      args: { item_id: TAGS.applyItem, tag_id: TAGS.applied },
      after: [{ item_id: TAGS.applyItem, tag_id: TAGS.applied }],
    },
    {
      name: 'changes nothing the second time',
      args: { item_id: TAGS.applyItem, tag_id: TAGS.applied },
      after: [],
    },
    {
      name: 'refuses a link named both ways',
      args: { item_id: TAGS.applyItem, tag_id: TAGS.applied, link_id: TAGS.applied },
    },
  ],
  'tags.remove': [
    givenWorkspace(TAGS.removeWorkspace),
    givenItem(TAGS.removeWorkspace, TAGS.removeItem),
    created(TAGS.removed, 'شحن', TAGS.removeWorkspace),
    applied(TAGS.removeItem, TAGS.removed),
    {
      name: 'deletes the link softly',
      args: { item_id: TAGS.removeItem, tag_id: TAGS.removed },
      after: [{ deleted_at: moment }],
    },
    {
      name: 'changes nothing the second time',
      args: { item_id: TAGS.removeItem, tag_id: TAGS.removed },
      after: [],
    },
    {
      name: 'puts the same link back',
      command: 'tags.apply',
      args: { item_id: TAGS.removeItem, tag_id: TAGS.removed },
      after: [{ deleted_at: null }],
    },
  ],
  'tags.merge': [
    givenWorkspace(TAGS.mergeWorkspace),
    givenItem(TAGS.mergeWorkspace, TAGS.mergeFirst),
    givenItem(TAGS.mergeWorkspace, TAGS.mergeSecond),
    created(TAGS.merged, 'موردين', TAGS.mergeWorkspace),
    created(TAGS.kept, 'الموردين', TAGS.mergeWorkspace),
    applied(TAGS.mergeFirst, TAGS.merged),
    applied(TAGS.mergeSecond, TAGS.merged),
    applied(TAGS.mergeSecond, TAGS.kept),
    {
      name: 're-points the links, keeps one link of an item that had both, and deletes the tag',
      args: { id: TAGS.merged, into: TAGS.kept },
      after: [
        { deleted_at: moment },
        { item_id: TAGS.mergeFirst, tag_id: TAGS.kept },
        { deleted_at: moment },
        { deleted_at: moment },
      ],
    },
    { name: 'refuses a merge into itself', args: { id: TAGS.kept, into: TAGS.kept } },
  ],
  'tags.delete': [
    givenWorkspace(TAGS.deleteWorkspace),
    givenItem(TAGS.deleteWorkspace, TAGS.deleteItem),
    created(TAGS.deleted, 'مرتجعات', TAGS.deleteWorkspace),
    applied(TAGS.deleteItem, TAGS.deleted),
    {
      name: 'takes it off its items and deletes it softly',
      args: { id: TAGS.deleted },
      after: [{ deleted_at: moment }, { deleted_at: moment }],
    },
  ],
  'tags.restore': [
    created(TAGS.restored, 'إيجار'),
    {
      name: 'deletes it',
      command: 'tags.delete',
      args: { id: TAGS.restored },
      after: [{ deleted_at: moment }],
    },
    { name: 'brings it back', args: { id: TAGS.restored }, after: [{ deleted_at: null }] },
    { name: 'changes nothing the second time', args: { id: TAGS.restored }, after: [] },
  ],
});

// The cases of the Repo contract, with their own small checks: `commands/contract.ts` imports this file.

function check(actual: Json | undefined, expected: Json, what: string) {
  if (actual !== undefined && isSame(actual, expected)) return;
  throw new Error(`${what}: ${JSON.stringify(actual)} instead of ${JSON.stringify(expected)}`);
}

async function refused(work: () => Promise<unknown>, code: string, what: string) {
  const error = await work().then(
    () => undefined,
    (reason: unknown) => reason,
  );
  check(error instanceof CommandError ? error.code : 'no refusal', code, what);
}

/** Two workspaces, two tags of the first («موردين» and «الموردين» of F4.2-AC5), a tenant-wide one, and its items. */
async function tagsOnItems(bench: ContractBench, count: number) {
  const { newId, transact } = bench;
  const [shop, kitchen, first, second, wide] = [newId(), newId(), newId(), newId(), newId()];
  const items = Array.from({ length: count }, () => newId()).sort();
  await transact(async (repo) => {
    for (const id of [shop, kitchen]) {
      await repo.insert('workspaces', { id, name: `Tags ${id}`, kind: 'business', sort_key: 'c0' });
    }
    await repo.insert('tags', { id: first, workspace_id: shop, name: `موردين ${first}` });
    await repo.insert('tags', { id: second, workspace_id: shop, name: `الموردين ${first}` });
    await repo.insert('tags', { id: wide, workspace_id: null, name: `ضرايب ${first}` });
    for (const [index, id] of items.entries()) {
      const item = {
        id,
        workspace_id: shop,
        type: 'note',
        title: `حاجة ${index + 1}`,
        sort_key: 'a0',
      };
      await repo.insert('items', item);
    }
  });
  return { shop, kitchen, first, second, wide, items };
}

const runAs = (bench: ContractBench, command: AnyCommand, args: Json) =>
  bench.transact((repo) =>
    executeCommand(command, args, { repo, session: bench.session, now: new Date() }),
  );

/** Undoes what a command changed as the undo engine does (02 §5.4): backwards, each inverse checked like an upload. */
async function undo(bench: ContractBench, command: AnyCommand, changes: readonly Change[]) {
  for (const change of [...changes].reverse()) {
    const inverse = command.invert?.(change);
    if (!inverse) throw new Error(`${command.name} cannot undo a change of ${change.entity_type}`);
    const resolved = resolveUpload(inverse, {});
    await runAs(bench, resolved.command, resolved.args);
  }
}

/** The live tags of each item, by item. */
const tagsOf = (bench: ContractBench, items: readonly string[]) =>
  bench.transact(async (repo) =>
    Promise.all(
      items.map(async (item_id) =>
        (await repo.find('item_tags', { item_id, deleted_at: null }))
          .map((link) => link['tag_id'] ?? null)
          .sort(),
      ),
    ),
  );

const tagRow = (bench: ContractBench, id: string) =>
  bench.transact((repo) => repo.get('tags', id)).then((row): Row => row ?? {});

export const tagCases = (): ContractCase[] => [
  {
    name: '[F4.2] merging «موردين» into «الموردين» re-points every item, and one undo brings both tags back',
    run: async (bench) => {
      const { first, second, items } = await tagsOnItems(bench, 7);
      const both = (index: number) => index % 2 === 0;
      for (const [index, item_id] of items.entries()) {
        await runAs(bench, applyTag, { item_id, tag_id: first });
        if (both(index)) await runAs(bench, applyTag, { item_id, tag_id: second });
      }
      // A deleted item keeps its tags, so that they are there when it comes back: the merge re-points them too.
      await bench.transact((repo) =>
        repo.update('items', items.at(-1) ?? '', { deleted_at: '2026-12-18T08:00:00.000Z' }),
      );
      const before = await tagsOf(bench, items);
      const changes = await runAs(bench, mergeTag, { id: first, into: second });
      check(
        await tagsOf(bench, items),
        items.map(() => [second]),
        'tags after the merge',
      );
      check((await tagRow(bench, first))['deleted_at'] !== null, true, 'the merged tag is deleted');
      await undo(bench, mergeTag, changes);
      check(await tagsOf(bench, items), before, 'tags after the undo');
      check((await tagRow(bench, first))['deleted_at'] ?? null, null, 'the merged tag is back');
    },
  },
  {
    name: '[F4.2] deleting a tag takes it off its items, and one undo puts it back on them',
    run: async (bench) => {
      const { first, wide, items } = await tagsOnItems(bench, 3);
      for (const item_id of items) {
        await runAs(bench, applyTag, { item_id, tag_id: first });
        await runAs(bench, applyTag, { item_id, tag_id: wide });
      }
      const changes = await runAs(bench, deleteTag, { id: first });
      check(
        await tagsOf(bench, items),
        items.map(() => [wide]),
        'tags after the delete',
      );
      await undo(bench, deleteTag, changes);
      check(
        await tagsOf(bench, items),
        items.map(() => [first, wide].sort()),
        'tags after the undo',
      );
      // The undo of a create deletes the tag again.
      const created = bench.newId();
      const create = await runAs(bench, createTag, { id: created, name: `جديد ${created}` });
      await undo(bench, createTag, create);
      check((await tagRow(bench, created))['deleted_at'] !== null, true, 'the new tag is deleted');
    },
  },
  {
    name: '[F4.2] a tag of a workspace stays with its items: no other workspace gets it, by apply or by merge',
    run: async (bench) => {
      const { kitchen, first, second, wide, items } = await tagsOnItems(bench, 1);
      const item_id = items[0] ?? '';
      const other = bench.newId();
      await bench.transact((repo) =>
        repo.insert('tags', { id: other, workspace_id: kitchen, name: `مطبخ ${other}` }),
      );
      await refused(
        () => runAs(bench, applyTag, { item_id, tag_id: other }),
        'E_NOT_FOUND',
        'apply',
      );
      await refused(
        () => runAs(bench, mergeTag, { id: first, into: other }),
        'E_NOT_FOUND',
        'merge into another workspace',
      );
      await refused(
        () => runAs(bench, mergeTag, { id: wide, into: first }),
        'E_NOT_FOUND',
        'merge of a tenant-wide tag into a tag of a workspace',
      );
      // A tenant-wide tag is on any item, and a tag of a workspace may merge into one.
      await runAs(bench, applyTag, { item_id, tag_id: wide });
      await runAs(bench, applyTag, { item_id, tag_id: second });
      await runAs(bench, mergeTag, { id: second, into: wide });
      check(await tagsOf(bench, [item_id]), [[wide]], 'tags after the merge');
      check(
        (
          await bench.transact((repo) =>
            repo.get('item_tags', itemTagId(bench.session.tenantId, item_id, wide)),
          )
        )?.['deleted_at'] ?? null,
        null,
        'the link has the id of its item and tag',
      );
      await refused(
        () => runAs(bench, applyTag, { item_id, tag_id: second }),
        'E_NOT_FOUND',
        'apply of a merged tag',
      );
    },
  },
];
