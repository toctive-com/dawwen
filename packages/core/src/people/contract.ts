// SPDX-License-Identifier: AGPL-3.0-only
// The contract of the person commands (T4.4-03): their runs for COMMAND_RUNS, and the cases of a delete, a create and
// the links of businesses with their undo. `commands/contract.ts` takes both, so that every Repo runs them: the memory
// one, SQLite on devices and Postgres. The aliases are the server's (`packages/db`, `aliases.integration.test.ts`).
import type { AnyCommand, Change, Session } from '../commands/define.js';
import { executeCommand, isSame } from '../commands/execute.js';
import { resolveUpload } from '../commands/registry.js';
import type { Json, Repo, Row } from '../commands/repo.js';
import {
  createPerson,
  deletePerson,
  linkPersonWorkspace,
  personWorkspaceId,
  unlinkPersonWorkspace,
} from './commands.js';
import { itemPersonId } from '../items/create.js';
import { mergePeople } from './merge.js';

// The shapes of `commands/contract.ts` that this file needs, written out: that file imports this one.
interface ContractBench {
  session: Session;
  newId: () => string;
  transact: <T>(work: (repo: Repo) => Promise<T>) => Promise<T>;
}
interface ContractCase {
  name: string;
  run: (bench: ContractBench) => Promise<void>;
}
interface GivenRun {
  name: string;
  given: string;
  row: Row & { id: string };
}
type Run = GivenRun | { name: string; command?: string; args: Json; after?: Row[] };

/** Fixed ids, because the runs are recorded for old clients. One workspace and person per command. */
const PEOPLE = {
  workspace: (n: number) => `01900000-0000-7000-8000-00000000cb${n.toString(16).padStart(2, '0')}`,
  person: (n: number) => `01900000-0000-7000-8000-00000000cc${n.toString(16).padStart(2, '0')}`,
  item: (n: number) => `01900000-0000-7000-8000-00000000cd${n.toString(16).padStart(2, '0')}`,
  link: (n: number) => `01900000-0000-7000-8000-00000000ce${n.toString(16).padStart(2, '0')}`,
};

const givenWorkspace = (n: number): GivenRun => ({
  name: 'holds a workspace',
  given: 'workspaces',
  row: { id: PEOPLE.workspace(n), name: `People ${n}`, kind: 'business', sort_key: 'd0' },
});

/** A person, a task in the workspace, and the person's link on it, as the server synced them down. */
const givenLinked = (n: number): GivenRun[] => [
  givenWorkspace(n),
  {
    name: 'holds a person',
    given: 'people',
    row: { id: PEOPLE.person(n), display_name: 'حسن المخزن', relationship: 'staff' },
  },
  {
    name: 'holds a task',
    given: 'items',
    row: {
      id: PEOPLE.item(n),
      workspace_id: PEOPLE.workspace(n),
      type: 'task',
      status: 'todo',
      title: 'استنى حسن يبعت الجرد',
      sort_key: 'a0',
    },
  },
  {
    name: 'holds the person on the task',
    given: 'item_people',
    row: {
      id: PEOPLE.link(n),
      item_id: PEOPLE.item(n),
      person_id: PEOPLE.person(n),
      role: 'waiting_on',
    },
  },
];

/** A run of `people.create`, to start from a person. */
const created = (n: number, more: Row = {}) => ({
  name: 'starts from a new person',
  command: 'people.create',
  args: { id: PEOPLE.person(n), display_name: 'كريم الألوميتال', ...more },
  after: [{ display_name: 'كريم الألوميتال', ...more }],
});

/** For every person command: what it must change, given the `now` of the runs. */
export const personRuns = (moment: string): Readonly<Record<string, readonly Run[]>> => ({
  'people.create': [
    givenWorkspace(1),
    {
      name: 'makes a person with the trimmed name, and links them to the business with a role',
      args: {
        // Upper case, as some platforms write a UUID: the row and the link take it in lower case.
        id: PEOPLE.person(1).toUpperCase(),
        display_name: ' حسن المخزن ',
        name_alt: 'Hassan',
        phone_e164: '+201012345678',
        relationship: 'staff',
        workspaces: [
          { workspace_id: PEOPLE.workspace(1).toUpperCase(), role_title: 'أمين المخزن' },
        ],
      },
      after: [
        {
          display_name: 'حسن المخزن',
          name_alt: 'Hassan',
          phone_e164: '+201012345678',
          relationship: 'staff',
        },
        {
          person_id: PEOPLE.person(1),
          workspace_id: PEOPLE.workspace(1),
          role_title: 'أمين المخزن',
        },
      ],
    },
    {
      name: 'makes a personal contact without a business',
      args: { id: PEOPLE.person(2), display_name: 'أم يوسف', relationship: 'family' },
      after: [{ display_name: 'أم يوسف', relationship: 'family' }],
    },
    { name: 'refuses an empty name', args: { id: PEOPLE.person(3), display_name: '  ' } },
    {
      name: 'refuses a phone that is not E.164',
      args: { id: PEOPLE.person(3), display_name: 'كريم', phone_e164: '01012345678' },
    },
    {
      name: 'refuses one business twice',
      args: {
        id: PEOPLE.person(3),
        display_name: 'كريم',
        workspaces: [{ workspace_id: PEOPLE.workspace(1) }, { workspace_id: PEOPLE.workspace(1) }],
      },
    },
  ],
  'people.update': [
    created(4),
    {
      name: 'changes only the given fields',
      args: {
        id: PEOPLE.person(4),
        patch: { name_alt: 'Karim', relationship: 'supplier', email: 'karim@example.com' },
      },
      after: [{ name_alt: 'Karim', relationship: 'supplier', email: 'karim@example.com' }],
    },
    {
      name: 'changes nothing the second time',
      args: { id: PEOPLE.person(4), patch: { name_alt: 'Karim' } },
      after: [],
    },
    {
      name: 'empties a field with null',
      args: { id: PEOPLE.person(4), patch: { email: null, notes: 'رقم تاني: 0225551234' } },
      after: [{ email: null, notes: 'رقم تاني: 0225551234' }],
    },
    { name: 'refuses an empty patch', args: { id: PEOPLE.person(4), patch: {} } },
    {
      name: 'refuses a field that is not editable',
      args: { id: PEOPLE.person(4), patch: { last_interaction_at: moment } },
    },
  ],
  'people.delete': [
    ...givenLinked(5),
    {
      name: 'takes the person off the task and deletes them softly',
      args: { id: PEOPLE.person(5) },
      after: [{ deleted_at: moment }, { deleted_at: moment }],
    },
  ],
  'people.restore': [
    created(6),
    {
      name: 'deletes the person',
      command: 'people.delete',
      args: { id: PEOPLE.person(6) },
      after: [{ deleted_at: moment }],
    },
    { name: 'brings them back', args: { id: PEOPLE.person(6) }, after: [{ deleted_at: null }] },
    { name: 'changes nothing the second time', args: { id: PEOPLE.person(6) }, after: [] },
  ],
  'people.removeItemLinks': [
    ...givenLinked(7),
    {
      name: 'takes the person off the task',
      args: { link_ids: [PEOPLE.link(7)] },
      after: [{ deleted_at: moment }],
    },
    {
      name: 'changes nothing the second time',
      args: { link_ids: [PEOPLE.link(7), PEOPLE.link(7)] },
      after: [],
    },
    { name: 'refuses no link', args: { link_ids: [] } },
  ],
  'people.relinkItem': [
    ...givenLinked(8),
    {
      name: 'takes the person off the task',
      command: 'people.removeItemLinks',
      args: { link_ids: [PEOPLE.link(8)] },
      after: [{ deleted_at: moment }],
    },
    {
      name: 'puts the same link back',
      args: { link_id: PEOPLE.link(8) },
      after: [{ deleted_at: null }],
    },
    { name: 'changes nothing the second time', args: { link_id: PEOPLE.link(8) }, after: [] },
  ],
  'people.linkWorkspace': [
    givenWorkspace(9),
    created(9),
    {
      name: 'links the person and the business with a role',
      args: { person_id: PEOPLE.person(9), workspace_id: PEOPLE.workspace(9), role_title: 'محاسب' },
      after: [
        { person_id: PEOPLE.person(9), workspace_id: PEOPLE.workspace(9), role_title: 'محاسب' },
      ],
    },
    {
      name: 'keeps the role when none is given',
      args: { person_id: PEOPLE.person(9), workspace_id: PEOPLE.workspace(9) },
      after: [],
    },
    {
      name: 'changes the role',
      args: {
        person_id: PEOPLE.person(9),
        workspace_id: PEOPLE.workspace(9),
        role_title: 'مدير الفرع',
      },
      after: [{ role_title: 'مدير الفرع' }],
    },
    {
      name: 'refuses a link named both ways',
      args: {
        person_id: PEOPLE.person(9),
        workspace_id: PEOPLE.workspace(9),
        link_id: PEOPLE.link(9),
      },
    },
  ],
  'people.unlinkWorkspace': [
    givenWorkspace(10),
    created(10),
    {
      name: 'links the person and the business',
      command: 'people.linkWorkspace',
      args: { person_id: PEOPLE.person(10), workspace_id: PEOPLE.workspace(10) },
      after: [
        { person_id: PEOPLE.person(10), workspace_id: PEOPLE.workspace(10), role_title: null },
      ],
    },
    {
      name: 'deletes the link softly',
      args: { person_id: PEOPLE.person(10), workspace_id: PEOPLE.workspace(10) },
      after: [{ deleted_at: moment }],
    },
    {
      name: 'changes nothing the second time',
      args: { person_id: PEOPLE.person(10), workspace_id: PEOPLE.workspace(10) },
      after: [],
    },
    {
      name: 'puts the same link back',
      command: 'people.linkWorkspace',
      args: { person_id: PEOPLE.person(10), workspace_id: PEOPLE.workspace(10) },
      after: [{ deleted_at: null }],
    },
  ],
  'people.merge': [
    ...givenLinked(11),
    created(12),
    {
      name: 'links the person that goes to the business',
      command: 'people.linkWorkspace',
      args: {
        person_id: PEOPLE.person(11),
        workspace_id: PEOPLE.workspace(11),
        role_title: 'أمين المخزن',
      },
      after: [
        {
          person_id: PEOPLE.person(11),
          workspace_id: PEOPLE.workspace(11),
          role_title: 'أمين المخزن',
        },
      ],
    },
    {
      name: 'moves the links to the person that stays, deletes the other softly and takes the chosen fields',
      args: {
        into: PEOPLE.person(12),
        ids: [PEOPLE.person(11).toUpperCase()],
        patch: { display_name: 'حسن المخزن', relationship: 'staff' },
      },
      after: [
        { deleted_at: moment },
        { item_id: PEOPLE.item(11), person_id: PEOPLE.person(12), role: 'waiting_on' },
        { deleted_at: moment },
        {
          person_id: PEOPLE.person(12),
          workspace_id: PEOPLE.workspace(11),
          role_title: 'أمين المخزن',
        },
        { deleted_at: moment },
        { display_name: 'حسن المخزن', relationship: 'staff' },
      ],
    },
    {
      name: 'refuses to merge a person into themselves',
      args: { into: PEOPLE.person(12), ids: [PEOPLE.person(12)] },
    },
    {
      name: 'refuses one person twice',
      args: { into: PEOPLE.person(12), ids: [PEOPLE.person(11), PEOPLE.person(11)] },
    },
    { name: 'refuses no person to merge', args: { into: PEOPLE.person(12), ids: [] } },
  ],
  'people.unmerge': [
    created(13),
    {
      name: 'takes the person away as a redo does',
      command: 'people.remerge',
      args: { id: PEOPLE.person(13) },
      after: [{ deleted_at: moment }],
    },
    { name: 'brings them back', args: { id: PEOPLE.person(13) }, after: [{ deleted_at: null }] },
    { name: 'changes nothing the second time', args: { id: PEOPLE.person(13) }, after: [] },
  ],
  'people.remerge': [
    created(14),
    {
      name: 'takes the person away',
      args: { id: PEOPLE.person(14) },
      after: [{ deleted_at: moment }],
    },
    { name: 'changes nothing the second time', args: { id: PEOPLE.person(14) }, after: [] },
  ],
});

// The cases of the Repo contract, with their own small checks: `commands/contract.ts` imports this file.

function check(actual: Json | undefined, expected: Json, what: string) {
  if (actual !== undefined && isSame(actual, expected)) return;
  throw new Error(`${what}: ${JSON.stringify(actual)} instead of ${JSON.stringify(expected)}`);
}

const runAs = (bench: ContractBench, command: AnyCommand, args: Json) =>
  bench.transact((repo) =>
    executeCommand(command, args, { repo, session: bench.session, now: new Date() }),
  );

/**
 * Undoes what a command changed as the undo engine does (02 §5.4): backwards, each inverse checked like an upload, and
 * a change whose inverse is `null` left to another one of the group.
 */
type Group = readonly { command: AnyCommand; changes: readonly Change[] }[];

/**
 * Undoes a group as the undo engine does (02 §5.4): backwards, each inverse checked like an upload, and a change whose
 * inverse is `null` left to another one of the group. Returns the group of the undo, which a redo undoes in turn.
 */
async function undoGroup(bench: ContractBench, group: Group): Promise<Group> {
  const done: { command: AnyCommand; changes: readonly Change[] }[] = [];
  for (const { command, changes } of [...group].reverse()) {
    for (const change of [...changes].reverse()) {
      const inverse = command.invert?.(change);
      if (inverse === null) continue;
      if (!inverse)
        throw new Error(`${command.name} cannot undo a change of ${change.entity_type}`);
      const resolved = resolveUpload(inverse, {});
      done.push({
        command: resolved.command,
        changes: await runAs(bench, resolved.command, resolved.args),
      });
    }
  }
  return done;
}

const undo = (bench: ContractBench, command: AnyCommand, changes: readonly Change[]) =>
  undoGroup(bench, [{ command, changes }]);

/** A workspace, a person, and `count` items of it with the person on each: open ones, and one deleted. */
async function personOnItems(bench: ContractBench, count: number) {
  const { newId, transact } = bench;
  const [workspace, person] = [newId(), newId()];
  const items = Array.from({ length: count }, () => newId()).sort();
  const links = items.map(() => newId());
  await transact(async (repo) => {
    await repo.insert('workspaces', {
      id: workspace,
      name: `People ${workspace}`,
      kind: 'business',
      sort_key: 'd0',
    });
    await repo.insert('people', { id: person, display_name: 'حسن المخزن' });
    for (const [index, id] of items.entries()) {
      await repo.insert('items', {
        id,
        workspace_id: workspace,
        type: 'task',
        status: 'todo',
        title: `حاجة ${index + 1}`,
        sort_key: 'a0',
        deleted_at: index === count - 1 ? '2026-12-18T08:00:00.000Z' : null,
      });
      await repo.insert('item_people', {
        id: links[index] ?? '',
        item_id: id,
        person_id: person,
        role: index % 2 === 0 ? 'waiting_on' : 'assignee',
      });
    }
  });
  return { workspace, person, items };
}

const row = (bench: ContractBench, table: string, id: string) =>
  bench.transact((repo) => repo.get(table, id)).then((found): Row => found ?? {});

/** The items that the person is live on, sorted. */
const itemsOf = (bench: ContractBench, person: string) =>
  bench.transact(async (repo) =>
    (await repo.find('item_people', { person_id: person, deleted_at: null }))
      .map((link) => link['item_id'] ?? null)
      .sort(),
  );

export const personCases = (): ContractCase[] => [
  {
    name: '[F4.4] deleting a person takes them off their items, and one undo brings both back',
    run: async (bench) => {
      const { person, items } = await personOnItems(bench, 4);
      const changes = await runAs(bench, deletePerson, { id: person });
      check(changes.length, items.length + 1, 'changes in one group');
      check(await itemsOf(bench, person), [], 'items after the delete');
      check(
        (await row(bench, 'items', items[0] ?? ''))['title'] ?? null,
        'حاجة 1',
        'the item stays',
      );
      const undone = await undo(bench, deletePerson, changes);
      check((await row(bench, 'people', person))['deleted_at'] ?? null, null, 'the person is back');
      // Also on the deleted item, which keeps its links for its own restore.
      check(await itemsOf(bench, person), items, 'items after the undo');
      // The redo, the undo of the undo, deletes the person and takes the links off again; and its undo once more.
      const redone = await undoGroup(bench, undone);
      check(
        (await row(bench, 'people', person))['deleted_at'] !== null,
        true,
        'deleted by the redo',
      );
      check(await itemsOf(bench, person), [], 'items after the redo');
      await undoGroup(bench, redone);
      check(await itemsOf(bench, person), items, 'items after undoing the redo');
    },
  },
  {
    name: '[F4.4] one undo of a create with businesses hides the person, and a business link keeps its role',
    run: async (bench) => {
      const { newId, transact } = bench;
      const [shop, kitchen, person] = [newId(), newId(), newId()];
      await transact(async (repo) => {
        for (const id of [shop, kitchen]) {
          await repo.insert('workspaces', {
            id,
            name: `People ${id}`,
            kind: 'business',
            sort_key: 'd0',
          });
        }
      });
      const create = await runAs(bench, createPerson, {
        id: person,
        display_name: 'كريم',
        workspaces: [
          { workspace_id: shop, role_title: 'مورد ألوميتال' },
          { workspace_id: kitchen },
        ],
      });
      check(create.length, 3, 'the person and two links');
      const link = personWorkspaceId(bench.session.tenantId, person, shop);
      // A new role, then the link off: each undo gives back what was there.
      const role = await runAs(bench, linkPersonWorkspace, {
        person_id: person,
        workspace_id: shop,
        role_title: 'شريك',
      });
      const off = await runAs(bench, unlinkPersonWorkspace, {
        link_id: link,
        role_title: null,
      });
      check((await row(bench, 'person_workspaces', link))['role_title'] ?? null, null, 'no role');
      await undo(bench, unlinkPersonWorkspace, off);
      const back = await row(bench, 'person_workspaces', link);
      check([back['deleted_at'] ?? null, back['role_title'] ?? null], [null, 'شريك'], 'link back');
      await undo(bench, linkPersonWorkspace, role);
      check(
        (await row(bench, 'person_workspaces', link))['role_title'] ?? null,
        'مورد ألوميتال',
        'the first role',
      );
      await undo(bench, createPerson, create);
      check((await row(bench, 'people', person))['deleted_at'] !== null, true, 'person deleted');
    },
  },
  {
    name: '[F4.4] a link of a deleted person or workspace is not made, and its undo changes nothing',
    run: async (bench) => {
      const { person, workspace } = await personOnItems(bench, 1);
      const link = await runAs(bench, linkPersonWorkspace, {
        person_id: person,
        workspace_id: workspace,
      });
      const off = await runAs(bench, unlinkPersonWorkspace, {
        person_id: person,
        workspace_id: workspace,
      });
      await runAs(bench, deletePerson, { id: person });
      // The undo of the unlink waits for the person: the link stays off.
      await undo(bench, unlinkPersonWorkspace, off);
      const id = personWorkspaceId(bench.session.tenantId, person, workspace);
      check((await row(bench, 'person_workspaces', id))['deleted_at'] !== null, true, 'still off');
      check(link.length, 1, 'one link made');
    },
  },
  {
    name: '[F4.4-AC3] a merge moves every link of two people to a third, and one undo gives back each link and person',
    run: async (bench) => {
      const { newId, transact, session } = bench;
      const [shop, kitchen, into, first, second] = [newId(), newId(), newId(), newId(), newId()];
      const [shared = '', own = ''] = [newId(), newId()].sort();
      const link = (item: string, person: string, role: string) =>
        itemPersonId(session.tenantId, item, person, role);
      await transact(async (repo) => {
        for (const id of [shop, kitchen]) {
          await repo.insert('workspaces', {
            id,
            name: `People ${id}`,
            kind: 'business',
            sort_key: 'd0',
          });
        }
        for (const [id, display_name] of [
          [into, 'حسن'],
          [first, 'حسن المخزن'],
          [second, 'الواد حسن'],
        ] as const) {
          await repo.insert('people', { id, display_name });
        }
        for (const id of [shared, own]) {
          await repo.insert('items', {
            id,
            workspace_id: shop,
            type: 'task',
            status: 'todo',
            title: `حاجة ${id}`,
            sort_key: 'a0',
          });
        }
        // The same item and role for the person that stays and both that go; a role of their own on another.
        for (const [item, person, role] of [
          [shared, into, 'waiting_on'],
          [shared, first, 'waiting_on'],
          [shared, second, 'waiting_on'],
          [shared, second, 'requester'],
          [own, first, 'assignee'],
        ] as const) {
          await repo.insert('item_people', {
            id: link(item, person, role),
            item_id: item,
            person_id: person,
            role,
          });
        }
        // The person that stays is in the shop without a role; both that go are in it with one.
        for (const [person, workspace, role_title] of [
          [into, shop, null],
          [first, shop, 'أمين المخزن'],
          [second, shop, 'سواق'],
          [second, kitchen, 'مورد'],
        ] as const) {
          await repo.insert('person_workspaces', {
            id: personWorkspaceId(session.tenantId, person, workspace),
            person_id: person,
            workspace_id: workspace,
            role_title,
          });
        }
      });
      const changes = await runAs(bench, mergePeople, {
        into,
        ids: [second, first],
        patch: { name_alt: 'Hassan' },
      });
      check(
        await itemsOf(bench, into),
        [own, shared, shared].sort(),
        'items of the one that stays',
      );
      check(await itemsOf(bench, first), [], 'items of the first');
      check(await itemsOf(bench, second), [], 'items of the second');
      const roles = async () =>
        Promise.all(
          [
            link(shared, into, 'waiting_on'),
            link(shared, into, 'requester'),
            link(own, into, 'assignee'),
          ].map(async (id) => (await row(bench, 'item_people', id))['deleted_at'] ?? null),
        );
      check(await roles(), [null, null, null], 'one link per item and role');
      const business = async (person: string, workspace: string) => {
        const found = await row(
          bench,
          'person_workspaces',
          personWorkspaceId(session.tenantId, person, workspace),
        );
        return [found['deleted_at'] ?? null, found['role_title'] ?? null];
      };
      // The first that goes in the order of the ids gives its role to the link that had none.
      const firstRole = first < second ? 'أمين المخزن' : 'سواق';
      check(await business(into, shop), [null, firstRole], 'the shop');
      check(await business(into, kitchen), [null, 'مورد'], 'the kitchen');
      check((await row(bench, 'people', first))['deleted_at'] !== null, true, 'first deleted');
      check((await row(bench, 'people', into))['name_alt'] ?? null, 'Hassan', 'chosen field');

      const undone = await undo(bench, mergePeople, changes);
      check((await row(bench, 'people', into))['name_alt'] ?? null, null, 'field back');
      for (const person of [first, second]) {
        check((await row(bench, 'people', person))['deleted_at'] ?? null, null, 'person back');
      }
      check(await itemsOf(bench, into), [shared], 'items of the one that stays again');
      check(await itemsOf(bench, first), [own, shared].sort(), 'items of the first again');
      check(await itemsOf(bench, second), [shared, shared], 'items of the second again');
      check(await business(into, shop), [null, null], 'the shop again');
      check((await business(into, kitchen))[0] !== null, true, 'no kitchen again');
      check(await business(first, shop), [null, 'أمين المخزن'], 'the first in the shop again');
      check(await business(second, kitchen), [null, 'مورد'], 'the second in the kitchen again');

      // The redo, the undo of the undo, merges again.
      await undoGroup(bench, undone);
      check((await row(bench, 'people', second))['deleted_at'] !== null, true, 'merged again');
      check(await itemsOf(bench, into), [own, shared, shared].sort(), 'items after the redo');
      check(await itemsOf(bench, second), [], 'items of the second after the redo');
    },
  },
];
