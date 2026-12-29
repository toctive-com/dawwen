// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { createMemoryBench } from '../test/memory-repo.js';
import type { AnyCommand, Change } from './commands/define.js';
import { executeCommand, parseArgs } from './commands/execute.js';
import { COMMANDS, resolveUpload } from './commands/registry.js';
import type { Row } from './commands/repo.js';
import { type ProjectStatus, projectStatusSchema } from './enums.js';
import {
  canChangeProjectStatus,
  createProject,
  createProjectGroup,
  deleteProject,
  deleteProjectGroup,
  moveProject,
  PROJECT_COMMANDS,
  PROJECT_STATUS_TRANSITIONS,
  regroupProject,
  removeProjectItems,
  restoreProject,
  restoreProjectGroup,
  setProjectStatus,
  updateProject,
  updateProjectGroup,
} from './project-commands.js';
import { applyTag, deleteTag, itemTagId } from './tags/commands.js';

/** A tenant with two businesses, a group in the first, and a project in that group. */
async function setUp() {
  const bench = createMemoryBench();
  const [shop, kitchen, group, project] = [
    bench.newId(),
    bench.newId(),
    bench.newId(),
    bench.newId(),
  ];
  await bench.transact(async (repo) => {
    for (const [id, name] of [
      [shop, 'المحل'],
      [kitchen, 'المطبخ'],
    ] as const) {
      await repo.insert('workspaces', { id, name, kind: 'business', sort_key: 'a0' });
    }
  });
  const run = (command: AnyCommand, args: unknown) =>
    bench.transact((repo) =>
      executeCommand(command, args as never, { repo, session: bench.session, now: new Date() }),
    );
  const row = (table: string, id: string) => bench.transact((repo) => repo.get(table, id));
  /** As the undo engine does it (02 §5.4): backwards, each inverse checked like an upload, `null` left to another. */
  const undo = async (command: AnyCommand, changes: Change[]) => {
    for (const change of [...changes].reverse()) {
      const inverse = command.invert?.(change);
      if (inverse === null) continue;
      if (!inverse) throw new Error(`${command.name} has no inverse for ${change.entity_type}`);
      const resolved = resolveUpload(inverse, {});
      await run(resolved.command, parseArgs(resolved.command, resolved.args));
    }
  };
  const addItem = async (more: Row = {}) => {
    const id = bench.newId();
    await bench.transact((repo) =>
      repo.insert('items', {
        id,
        workspace_id: shop,
        project_id: project,
        type: 'task',
        title: 'كلم المقاول',
        status: 'todo',
        sort_key: 'a0',
        ...more,
      }),
    );
    return id;
  };
  await run(createProjectGroup, { id: group, workspace_id: shop, name: 'الفروع', sort_key: 'a0' });
  await run(createProject, {
    id: project,
    workspace_id: shop,
    group_id: group,
    name: 'افتتاح فرع التجمع',
    sort_key: 'a0',
  });
  return { ...bench, shop, kitchen, group, project, run, row, undo, addItem };
}

describe('the status of a project (F4.2 Behavior 1)', () => {
  const statuses = projectStatusSchema.options;
  const pairs = statuses.flatMap((from) => statuses.map((to) => [from, to] as const));

  test('active → paused ⇄ active → done, archived from any state, reopening gives active', () => {
    expect(PROJECT_STATUS_TRANSITIONS).toEqual({
      active: ['paused', 'done', 'archived'],
      paused: ['active', 'archived'],
      done: ['active', 'archived'],
      archived: ['active', 'paused', 'done'],
    });
    for (const from of statuses) expect(canChangeProjectStatus(from, 'archived')).toBe(true);
  });

  test('every step can be undone', () => {
    for (const [from, to] of pairs) {
      if (canChangeProjectStatus(from, to)) expect(canChangeProjectStatus(to, from)).toBe(true);
    }
  });

  test.each(pairs)(
    '%s → %s is allowed by the table, or refused and nothing written',
    async (from, to) => {
      const { project, run, row } = await setUp();
      // Every status is one step from `active`, where a new project starts.
      await run(setProjectStatus, { id: project, status: from });
      expect((await row('projects', project))?.['status']).toBe(from);
      if (canChangeProjectStatus(from, to)) {
        const changes = await run(setProjectStatus, { id: project, status: to });
        expect((await row('projects', project))?.['status']).toBe(to);
        // The same status again changes nothing.
        expect(changes).toHaveLength(from === to ? 0 : 1);
        for (const change of changes) {
          expect(setProjectStatus.invert?.(change)).toEqual({
            name: 'project.setStatus',
            v: 1,
            args: { id: project, status: from },
          });
        }
      } else {
        await expect(run(setProjectStatus, { id: project, status: to })).rejects.toMatchObject({
          code: 'E_STATUS_TRANSITION',
          fields: ['status'],
        });
        expect((await row('projects', project))?.['status']).toBe(from);
      }
    },
  );

  test('the open items of a done project stay as they are', async () => {
    const { project, run, row, addItem } = await setUp();
    const item = await addItem();
    expect(await run(setProjectStatus, { id: project, status: 'done' })).toHaveLength(1);
    expect(await row('items', item)).toMatchObject({ status: 'todo', project_id: project });
  });
});

describe('groups (F4.2 Behavior 2)', () => {
  test('a group belongs to a live workspace and is renamed, moved and undone', async () => {
    const { newId, shop, group, run, row, undo } = await setUp();
    await expect(
      run(createProjectGroup, { id: newId(), workspace_id: newId(), name: 'x', sort_key: 'a0' }),
    ).rejects.toMatchObject({ code: 'E_NOT_FOUND', fields: ['workspaces'] });
    const changes = await run(updateProjectGroup, {
      id: group,
      patch: { name: ' التسويق ', sort_key: 'a1' },
    });
    expect(await row('project_groups', group)).toMatchObject({
      workspace_id: shop,
      name: 'التسويق',
      sort_key: 'a1',
    });
    await undo(updateProjectGroup, changes);
    expect(await row('project_groups', group)).toMatchObject({ name: 'الفروع', sort_key: 'a0' });
  });

  test('deleting a group ungroups its projects, never deletes them, and one undo regroups them', async () => {
    const { newId, shop, group, project, run, row, undo } = await setUp();
    const other = newId();
    await run(createProject, {
      id: other,
      workspace_id: shop,
      group_id: group,
      name: 'حملة رمضان',
      sort_key: 'a1',
    });
    const changes = await run(deleteProjectGroup, { id: group });
    expect(changes.map(({ entity_type }) => entity_type)).toEqual([
      'projects',
      'projects',
      'project_groups',
    ]);
    for (const id of [project, other]) {
      expect(await row('projects', id)).toMatchObject({ group_id: null, deleted_at: null });
    }
    expect((await row('project_groups', group))?.['deleted_at']).toEqual(expect.any(String));
    // A deleted group takes no projects.
    await expect(run(regroupProject, { id: project, group_id: group })).rejects.toMatchObject({
      code: 'E_NOT_FOUND',
      fields: ['project_groups'],
    });
    await undo(deleteProjectGroup, changes);
    expect(await row('project_groups', group)).toMatchObject({ deleted_at: null });
    for (const id of [project, other]) {
      expect((await row('projects', id))?.['group_id']).toBe(group);
    }
  });

  test('restoring a group of a deleted workspace is refused', async () => {
    const { shop, group, run, transact } = await setUp();
    await run(deleteProjectGroup, { id: group });
    await transact((repo) =>
      repo.update('workspaces', shop, { deleted_at: '2026-12-29T10:00:00.000Z' }),
    );
    await expect(run(restoreProjectGroup, { id: group })).rejects.toMatchObject({
      code: 'E_NOT_FOUND',
      fields: ['workspaces'],
    });
  });
});

describe('projects (F4.2 Behavior 1)', () => {
  test('a project takes a group of its own workspace only', async () => {
    const { newId, kitchen, group, project, run } = await setUp();
    await expect(
      run(createProject, {
        id: newId(),
        workspace_id: kitchen,
        group_id: group,
        name: 'مشروع',
        sort_key: 'a0',
      }),
    ).rejects.toMatchObject({ code: 'E_NOT_FOUND', fields: ['group_id'] });
    const kitchenGroup = newId();
    await run(createProjectGroup, {
      id: kitchenGroup,
      workspace_id: kitchen,
      name: 'المنيو',
      sort_key: 'a0',
    });
    await expect(
      run(regroupProject, { id: project, group_id: kitchenGroup }),
    ).rejects.toMatchObject({ code: 'E_NOT_FOUND', fields: ['group_id'] });
  });

  test('a project cannot end before it starts, also when one date is changed', async () => {
    const { newId, shop, project, run, row } = await setUp();
    const dates = { start_date: '2027-03-01', target_date: '2027-01-01' };
    await expect(
      run(createProject, { id: newId(), workspace_id: shop, name: 'x', sort_key: 'a0', ...dates }),
    ).rejects.toMatchObject({ code: 'E_INVALID_ARGS', fields: ['target_date'] });
    await run(updateProject, { id: project, patch: { start_date: '2027-02-01' } });
    await expect(
      run(updateProject, { id: project, patch: { target_date: '2027-01-15' } }),
    ).rejects.toMatchObject({ code: 'E_INVALID_ARGS' });
    expect((await row('projects', project))?.['target_date']).toBeNull();
  });

  test('a rename is undone to the old name, and fields that the patch does not name stay', async () => {
    const { project, run, row, undo } = await setUp();
    await run(updateProject, { id: project, patch: { color: 'teal' } });
    const changes = await run(updateProject, { id: project, patch: { name: 'فرع التجمع' } });
    expect(changes[0]).toMatchObject({ before: { name: 'افتتاح فرع التجمع' } });
    await undo(updateProject, changes);
    expect(await row('projects', project)).toMatchObject({
      name: 'افتتاح فرع التجمع',
      color: 'teal',
    });
  });

  test('a new project is undone by deleting it', async () => {
    const { newId, shop, run, row, undo } = await setUp();
    const id = newId();
    const changes = await run(createProject, {
      id,
      workspace_id: shop,
      name: 'حملة رمضان',
      sort_key: 'a1',
    });
    expect(await row('projects', id)).toMatchObject({ status: 'active', group_id: null });
    await undo(createProject, changes);
    expect((await row('projects', id))?.['deleted_at']).toEqual(expect.any(String));
  });
});

describe('moving a project to another workspace (F4.2-AC3)', () => {
  test('[F4.2-AC3] moves the project with its 12 items in one group that one undo reverts', async () => {
    const { shop, kitchen, group, project, run, row, undo, addItem } = await setUp();
    const items = [];
    for (let index = 0; index < 12; index += 1) {
      items.push(
        await addItem(
          index === 0
            ? { status: 'done', completed_at: '2026-12-28T10:00:00.000Z' }
            : index === 1
              ? { deleted_at: '2026-12-28T10:00:00.000Z' }
              : {},
        ),
      );
    }
    // An item of another project stays.
    const outside = await addItem({ project_id: null });
    const changes = await run(moveProject, { id: project, workspace_id: kitchen });
    expect(changes).toHaveLength(13);
    expect(changes[0]).toMatchObject({
      entity_type: 'projects',
      before: { workspace_id: shop, group_id: group },
      after: { workspace_id: kitchen, group_id: null },
    });
    for (const id of items) expect((await row('items', id))?.['workspace_id']).toBe(kitchen);
    expect((await row('items', outside))?.['workspace_id']).toBe(shop);
    // The items follow their project back: they have no inverse of their own.
    expect(changes.slice(1).map((change) => moveProject.invert?.(change))).toEqual(
      items.map(() => null),
    );
    await undo(moveProject, changes);
    expect(await row('projects', project)).toMatchObject({ workspace_id: shop, group_id: group });
    for (const id of items) expect((await row('items', id))?.['workspace_id']).toBe(shop);
  });

  test('takes a group of the new workspace, and refuses one of another', async () => {
    const { newId, kitchen, group, project, run, row } = await setUp();
    const kitchenGroup = newId();
    await run(createProjectGroup, {
      id: kitchenGroup,
      workspace_id: kitchen,
      name: 'المنيو',
      sort_key: 'a0',
    });
    await expect(
      run(moveProject, { id: project, workspace_id: kitchen, group_id: group }),
    ).rejects.toMatchObject({ code: 'E_NOT_FOUND', fields: ['group_id'] });
    await run(moveProject, { id: project, workspace_id: kitchen, group_id: kitchenGroup });
    expect(await row('projects', project)).toMatchObject({
      workspace_id: kitchen,
      group_id: kitchenGroup,
    });
  });

  test('refuses a deleted workspace and a deleted project', async () => {
    const { newId, project, run, transact } = await setUp();
    await expect(run(moveProject, { id: project, workspace_id: newId() })).rejects.toMatchObject({
      code: 'E_NOT_FOUND',
      fields: ['workspaces'],
    });
    const gone = newId();
    await transact((repo) =>
      repo.insert('workspaces', {
        id: gone,
        name: 'قديم',
        kind: 'business',
        sort_key: 'a0',
        deleted_at: '2026-12-28T10:00:00.000Z',
      }),
    );
    await expect(run(moveProject, { id: project, workspace_id: gone })).rejects.toMatchObject({
      code: 'E_NOT_FOUND',
    });
    await run(deleteProject, { id: project });
    await expect(run(moveProject, { id: project, workspace_id: gone })).rejects.toMatchObject({
      code: 'E_NOT_FOUND',
      fields: ['projects'],
    });
  });

  test('inside its own workspace only the group changes, and the undo regroups it', async () => {
    const { shop, group, project, run, row, undo, addItem } = await setUp();
    const item = await addItem();
    const changes = await run(moveProject, { id: project, workspace_id: shop });
    expect(changes).toEqual([
      expect.objectContaining({ before: { group_id: group }, after: { group_id: null } }),
    ]);
    expect(moveProject.invert?.(changes[0] as Change)).toMatchObject({ name: 'project.regroup' });
    await undo(moveProject, changes);
    expect((await row('projects', project))?.['group_id']).toBe(group);
    expect((await row('items', item))?.['workspace_id']).toBe(shop);
  });
});

describe('deleting a project (F4.2 "Edge cases")', () => {
  test('soft-deletes it, leaves its items in the workspace without a project, and one undo restores all', async () => {
    const { shop, project, run, row, undo, addItem } = await setUp();
    const [first, second] = [await addItem(), await addItem({ type: 'note', status: null })];
    const changes = await run(deleteProject, { id: project });
    expect(changes.map(({ entity_type }) => entity_type)).toEqual(['items', 'items', 'projects']);
    for (const id of [first, second]) {
      expect(await row('items', id)).toMatchObject({
        workspace_id: shop,
        project_id: null,
        deleted_at: null,
      });
    }
    await undo(deleteProject, changes);
    expect(await row('projects', project)).toMatchObject({ deleted_at: null });
    for (const id of [first, second]) {
      expect((await row('items', id))?.['project_id']).toBe(project);
    }
  });

  test('a restore leaves an item that got another place since', async () => {
    const { newId, kitchen, project, run, row, transact, addItem } = await setUp();
    const [moved, filed, kept] = [await addItem(), await addItem(), await addItem()];
    await run(deleteProject, { id: project });
    const other = newId();
    await run(createProject, { id: other, workspace_id: kitchen, name: 'المنيو', sort_key: 'a0' });
    await transact(async (repo) => {
      await repo.update('items', moved, { workspace_id: kitchen });
      await repo.update('items', filed, { workspace_id: kitchen, project_id: other });
    });
    const changes = await run(restoreProject, {
      id: project,
      item_ids: [moved, filed, kept, kept],
    });
    expect(changes).toHaveLength(2);
    expect(await row('items', moved)).toMatchObject({ project_id: null });
    expect(await row('items', filed)).toMatchObject({ project_id: other });
    expect(await row('items', kept)).toMatchObject({ project_id: project });
    // Deleting it again undoes the restore; an item leaves the project alone with `project.removeItems`.
    expect(changes.map((change) => restoreProject.invert?.(change))).toEqual([
      { name: 'project.delete', v: 1, args: { id: project } },
      { name: 'project.removeItems', v: 1, args: { id: project, item_ids: [kept] } },
    ]);
  });
});

test('every project command is in the registry, offline, and undoable', () => {
  for (const command of PROJECT_COMMANDS) {
    expect(COMMANDS).toContain(command);
    expect(command.clientCallable).toBe(true);
    expect(command.invert).toBeTypeOf('function');
  }
});

test('a status is one of the four', () => {
  const statuses: ProjectStatus[] = ['active', 'paused', 'done', 'archived'];
  expect(projectStatusSchema.options).toEqual(statuses);
});

describe('the undo of the project commands', () => {
  test('a new group is undone by deleting it, and a restore by deleting it again', async () => {
    const { newId, shop, run, row, undo } = await setUp();
    const id = newId();
    const created = await run(createProjectGroup, {
      id,
      workspace_id: shop,
      name: 'التسويق',
      sort_key: 'a1',
    });
    await undo(createProjectGroup, created);
    expect((await row('project_groups', id))?.['deleted_at']).toEqual(expect.any(String));
    const restored = await run(restoreProjectGroup, { id });
    expect(await row('project_groups', id)).toMatchObject({ deleted_at: null });
    await undo(restoreProjectGroup, restored);
    expect((await row('project_groups', id))?.['deleted_at']).toEqual(expect.any(String));
  });

  test('a regroup is undone to the old group, also to none', async () => {
    const { group, project, run, row, undo } = await setUp();
    const out = await run(regroupProject, { id: project, group_id: null });
    expect((await row('projects', project))?.['group_id']).toBeNull();
    const back = await run(regroupProject, { id: project, group_id: group });
    await undo(regroupProject, back);
    expect((await row('projects', project))?.['group_id']).toBeNull();
    await run(regroupProject, { id: project, group_id: group });
    await undo(regroupProject, out);
    expect((await row('projects', project))?.['group_id']).toBe(group);
  });

  test('a project without a group moves to another workspace and back without one', async () => {
    const { shop, kitchen, project, run, row, undo } = await setUp();
    await run(regroupProject, { id: project, group_id: null });
    const changes = await run(moveProject, { id: project, workspace_id: kitchen });
    // Only the workspace changed: the inverse leaves it without a group.
    expect(changes[0]).toMatchObject({ before: { workspace_id: shop } });
    expect(moveProject.invert?.(changes[0] as Change)).toEqual({
      name: 'project.move',
      v: 1,
      args: { id: project, workspace_id: shop, group_id: null, missing_group: 'ungroup' },
    });
    await undo(moveProject, changes);
    expect(await row('projects', project)).toMatchObject({ workspace_id: shop, group_id: null });
  });

  test('a move inside the workspace into a group is undone to no group', async () => {
    const { group, project, shop, run, row, undo } = await setUp();
    await run(regroupProject, { id: project, group_id: null });
    const changes = await run(moveProject, { id: project, workspace_id: shop, group_id: group });
    expect(moveProject.invert?.(changes[0] as Change)).toEqual({
      name: 'project.regroup',
      v: 1,
      args: { id: project, group_id: null },
    });
    await undo(moveProject, changes);
    expect((await row('projects', project))?.['group_id']).toBeNull();
  });

  test('a change that names no old value cannot be undone', () => {
    const id = '01900000-0000-7000-8000-000000000001';
    const created = (entity_type: string): Change => ({
      entity_type,
      entity_id: id,
      before: null,
      after: { name: 'x' },
    });
    const without = (entity_type: string, before: Row): Change => ({
      entity_type,
      entity_id: id,
      before,
      after: {},
    });
    expect(updateProjectGroup.invert?.(created('project_groups'))).toBeUndefined();
    expect(updateProject.invert?.(created('projects'))).toBeUndefined();
    expect(moveProject.invert?.(created('projects'))).toBeUndefined();
    expect(setProjectStatus.invert?.(without('projects', {}))).toBeUndefined();
    expect(regroupProject.invert?.(without('projects', { name: 'x' }))).toBeUndefined();
    expect(regroupProject.invert?.(created('projects'))).toBeUndefined();
    // A project or an item that had no group or project before.
    expect(deleteProjectGroup.invert?.(without('projects', { group_id: null }))).toBeUndefined();
    expect(deleteProject.invert?.(without('items', { project_id: null }))).toBeUndefined();
  });

  test('restoring a group or a project that never existed is refused', async () => {
    const { newId, run } = await setUp();
    await expect(run(restoreProjectGroup, { id: newId() })).rejects.toMatchObject({
      code: 'E_NOT_FOUND',
      fields: ['project_groups'],
    });
    await expect(run(restoreProject, { id: newId() })).rejects.toMatchObject({
      code: 'E_NOT_FOUND',
      fields: ['projects'],
    });
  });
});

describe('the review of the project commands', () => {
  test('deleting a group leaves a deleted project in it, and its undo still works', async () => {
    const { newId, shop, group, project, run, row, undo } = await setUp();
    const gone = newId();
    await run(createProject, {
      id: gone,
      workspace_id: shop,
      group_id: group,
      name: 'حملة قديمة',
      sort_key: 'a1',
    });
    await run(deleteProject, { id: gone });
    const changes = await run(deleteProjectGroup, { id: group });
    expect(changes.map(({ entity_id }) => entity_id)).toEqual([project, group]);
    expect((await row('projects', gone))?.['group_id']).toBe(group);
    await undo(deleteProjectGroup, changes);
    expect((await row('projects', project))?.['group_id']).toBe(group);
  });

  test('a project restored after its group was deleted leaves the group, and its undo deletes it again', async () => {
    const { group, project, run, row, undo } = await setUp();
    await run(deleteProject, { id: project });
    await run(deleteProjectGroup, { id: group });
    const changes = await run(restoreProject, { id: project });
    expect(changes[0]).toMatchObject({
      before: { group_id: group },
      after: { deleted_at: null, group_id: null },
    });
    await undo(restoreProject, changes);
    expect((await row('projects', project))?.['deleted_at']).toEqual(expect.any(String));
  });

  test('a project restored while its group lives stays in it', async () => {
    const { group, project, run, row } = await setUp();
    await run(deleteProject, { id: project });
    await run(restoreProject, { id: project });
    expect(await row('projects', project)).toMatchObject({ deleted_at: null, group_id: group });
  });

  test('a move takes the tags of the old workspace off the items, and its undo and redo follow', async () => {
    const { newId, shop, kitchen, project, run, row, undo, addItem, transact, session } =
      await setUp();
    const [shopTag, wideTag, kitchenTag] = [newId(), newId(), newId()];
    const item = await addItem();
    const link = (tag: string) => itemTagId(session.tenantId, item, tag);
    await transact(async (repo) => {
      await repo.insert('tags', { id: shopTag, workspace_id: shop, name: 'موردين' });
      await repo.insert('tags', { id: wideTag, workspace_id: null, name: 'ضرايب' });
      await repo.insert('tags', { id: kitchenTag, workspace_id: kitchen, name: 'منيو' });
      for (const tag of [shopTag, wideTag]) {
        await repo.insert('item_tags', { id: link(tag), item_id: item, tag_id: tag });
      }
    });
    const linkGone = async (tag: string) => (await row('item_tags', link(tag)))?.['deleted_at'];
    const changes = await run(moveProject, { id: project, workspace_id: kitchen });
    expect(changes.map(({ entity_type }) => entity_type)).toEqual([
      'item_tags',
      'projects',
      'items',
    ]);
    expect(await linkGone(shopTag)).toEqual(expect.any(String));
    expect(await linkGone(wideTag)).toBeNull();
    await undo(moveProject, changes);
    expect((await row('items', item))?.['workspace_id']).toBe(shop);
    expect(await linkGone(shopTag)).toBeNull();
    // The redo moves it again, and the tag of the shop goes again.
    await run(moveProject, { id: project, workspace_id: kitchen });
    expect(await linkGone(shopTag)).toEqual(expect.any(String));
    // A move inside one workspace keeps every tag.
    await run(moveProject, { id: project, workspace_id: kitchen });
    expect(await linkGone(wideTag)).toBeNull();
  });

  test('[F4.2-AC3] the undo of a move survives a delete of the old group: the project comes back without one', async () => {
    const { shop, kitchen, group, project, run, row, undo, addItem } = await setUp();
    const item = await addItem();
    const changes = await run(moveProject, { id: project, workspace_id: kitchen });
    await run(deleteProjectGroup, { id: group });
    await undo(moveProject, changes);
    expect(await row('projects', project)).toMatchObject({ workspace_id: shop, group_id: null });
    expect((await row('items', item))?.['workspace_id']).toBe(shop);
    // Without `missing_group`, a deleted group is refused as before.
    await expect(
      run(moveProject, { id: project, workspace_id: shop, group_id: group }),
    ).rejects.toMatchObject({ code: 'E_NOT_FOUND', fields: ['project_groups'] });
  });

  test('a restore that only puts items back, on a live project, is undone item by item', async () => {
    const { newId, project, run, row, undo, addItem } = await setUp();
    const item = await addItem({ project_id: null });
    const changes = await run(restoreProject, { id: project, item_ids: [item] });
    expect(changes).toEqual([expect.objectContaining({ entity_type: 'items' })]);
    await undo(restoreProject, changes);
    expect((await row('items', item))?.['project_id']).toBeNull();
    // `project.removeItems` leaves items of other projects, and refuses an unknown project.
    const other = await addItem({ project_id: null });
    expect(await run(removeProjectItems, { id: project, item_ids: [other] })).toEqual([]);
    await expect(run(removeProjectItems, { id: newId(), item_ids: [item] })).rejects.toMatchObject({
      code: 'E_NOT_FOUND',
      fields: ['projects'],
    });
    const removed = await run(removeProjectItems, {
      id: project,
      item_ids: [await addItem()],
    });
    // An id in upper case names the same item (the ids of the bench have no letters, so this one has).
    const shouted = newId().replace(/^.{8}/, 'abcdefab');
    await addItem({ id: shouted });
    expect(
      await run(removeProjectItems, {
        id: project.toUpperCase(),
        item_ids: [shouted.toUpperCase()],
      }),
    ).toEqual([expect.objectContaining({ entity_id: shouted })]);
    expect(removeProjectItems.invert?.(removed[0] as Change)).toMatchObject({
      name: 'project.restore',
      args: { id: project },
    });
    expect(
      removeProjectItems.invert?.({
        entity_type: 'items',
        entity_id: item,
        before: null,
        after: {},
      }),
    ).toBeUndefined();
    expect(
      restoreProject.invert?.({ entity_type: 'items', entity_id: item, before: {}, after: {} }),
    ).toBeUndefined();
  });
});

describe('the second review of the project commands', () => {
  test('the undo of a move goes through when an old tag was deleted since, and leaves that tag off', async () => {
    const { newId, shop, kitchen, project, run, row, undo, addItem, transact, session } =
      await setUp();
    const [tag, kept] = [newId(), newId()];
    const item = await addItem();
    const link = (one: string) => itemTagId(session.tenantId, item, one);
    await transact(async (repo) => {
      await repo.insert('tags', { id: tag, workspace_id: shop, name: 'موردين' });
      await repo.insert('tags', { id: kept, workspace_id: shop, name: 'ضرايب' });
      for (const one of [tag, kept]) {
        await repo.insert('item_tags', { id: link(one), item_id: item, tag_id: one });
      }
    });
    const changes = await run(moveProject, { id: project, workspace_id: kitchen });
    await run(deleteTag, { id: tag });
    await undo(moveProject, changes);
    expect(await row('projects', project)).toMatchObject({ workspace_id: shop });
    expect((await row('item_tags', link(tag)))?.['deleted_at']).toEqual(expect.any(String));
    expect((await row('item_tags', link(kept)))?.['deleted_at']).toBeNull();
  });

  test('a link put back by its id is no change while its tag does not fit the item’s workspace', async () => {
    const { newId, shop, kitchen, project, run, row, addItem, transact, session } = await setUp();
    const tag = newId();
    const item = await addItem();
    const link = itemTagId(session.tenantId, item, tag);
    await transact(async (repo) => {
      await repo.insert('tags', { id: tag, workspace_id: shop, name: 'موردين' });
      await repo.insert('item_tags', { id: link, item_id: item, tag_id: tag });
    });
    await run(moveProject, { id: project, workspace_id: kitchen });
    expect(await run(applyTag, { link_id: link })).toEqual([]);
    expect((await row('item_tags', link))?.['deleted_at']).toEqual(expect.any(String));
    // Back in the shop, it fits again.
    await run(moveProject, { id: project, workspace_id: shop });
    expect(await run(applyTag, { link_id: link })).toHaveLength(1);
    await expect(run(applyTag, { link_id: newId() })).rejects.toMatchObject({
      code: 'E_NOT_FOUND',
      fields: ['link_id'],
    });
  });

  test('the undo of project.removeItems does not bring back a project deleted after it', async () => {
    const { project, run, row, undo, addItem } = await setUp();
    const item = await addItem();
    const removed = await run(removeProjectItems, { id: project, item_ids: [item] });
    await run(deleteProject, { id: project });
    await undo(removeProjectItems, removed);
    expect((await row('projects', project))?.['deleted_at']).toEqual(expect.any(String));
    expect((await row('items', item))?.['project_id']).toBeNull();
    // On a live project it puts the item back, and only the item.
    await run(restoreProject, { id: project });
    expect(await undo(removeProjectItems, removed)).toBeUndefined();
    expect((await row('items', item))?.['project_id']).toBe(project);
  });
});
