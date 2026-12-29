// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { createMemoryBench } from '../../test/memory-repo.js';
import { ALIASED_TABLES, aliasNormOf, aliasTextsOf } from '../aliases.js';
import type { AnyCommand, Change } from '../commands/define.js';
import { executeCommand, parseArgs } from '../commands/execute.js';
import { OFFLINE_INVENTORY } from '../commands/offline-inventory.js';
import { COMMANDS, resolveUpload } from '../commands/registry.js';
import type { Repo, Row } from '../commands/repo.js';
import { deterministicId } from '../ids.js';
import {
  addPersonAlias,
  createPerson,
  deletePerson,
  linkPersonWorkspace,
  PERSON_COMMANDS,
  personAliasId,
  personWorkspaceId,
  phoneFields,
  relinkPersonItem,
  removePersonAlias,
  removePersonItemLinks,
  restorePerson,
  unlinkPersonWorkspace,
  updatePerson,
} from './commands.js';

/**
 * The memory Repo, with `entity_aliases` beside it: devices never hold that table (the server writes it), so the online
 * alias commands run on this one only. The rows outlive a failed transaction, which these tests do not need.
 */
function withAliases(): (repo: Repo) => Repo {
  const aliases: Row[] = [];
  const copy = (row: Row | undefined) => (row ? { ...row } : undefined);
  return (repo) => ({
    get: (table, id, options) =>
      table === 'entity_aliases'
        ? Promise.resolve(copy(aliases.find((row) => row['id'] === id)))
        : repo.get(table, id, options),
    find: (table, where) =>
      table === 'entity_aliases'
        ? Promise.resolve(
            aliases
              .filter((row) => Object.entries(where).every(([key, value]) => row[key] === value))
              .map((row) => ({ ...row })),
          )
        : repo.find(table, where),
    insert: (table, row) => {
      if (table !== 'entity_aliases') return repo.insert(table, row);
      aliases.push({ weight: 1, provenance: 'owner', expires_at: null, ...row });
      return Promise.resolve();
    },
    update: (table, id, patch) => {
      if (table !== 'entity_aliases') return repo.update(table, id, patch);
      Object.assign(aliases.find((row) => row['id'] === id) ?? {}, patch);
      return Promise.resolve();
    },
  });
}

/** A tenant with two businesses and a person «حسن» linked to the first. */
async function setUp() {
  const bench = createMemoryBench(withAliases());
  const [shop, kitchen, person] = [bench.newId(), bench.newId(), bench.newId()];
  await bench.transact(async (repo) => {
    for (const [id, name] of [
      [shop, 'المحل'],
      [kitchen, 'المطبخ'],
    ] as const) {
      await repo.insert('workspaces', { id, name, kind: 'business', sort_key: 'a0' });
    }
  });
  let clock = Date.UTC(2026, 11, 29, 10);
  const run = (command: AnyCommand, args: unknown) =>
    bench.transact((repo) =>
      executeCommand(command, args as never, {
        repo,
        session: bench.session,
        // A later moment each time, so that an end "now" is in the past for the next command.
        now: new Date((clock += 1000)),
      }),
    );
  const row = (table: string, id: string) => bench.transact((repo) => repo.get(table, id));
  const find = (table: string, where: Row) =>
    bench.transact((repo) => repo.find(table, where as Record<string, string | null>));
  /** As the undo engine does it (02 §5.4): backwards, each inverse checked like an upload, `null` left to another. */
  const undo = async (command: AnyCommand, changes: Change[]) => {
    for (const change of [...changes].reverse()) {
      const inverse = command.invert?.(change);
      if (inverse === null) continue;
      if (!inverse) throw new Error(`${command.name} has no inverse for ${change.entity_type}`);
      const known = COMMANDS.find(({ name }) => name === inverse.name);
      if (!known) throw new Error(`No command ${inverse.name}`);
      // The alias commands are online only: the engine checks them on the server, not like an upload.
      const resolved = known.clientCallable ? resolveUpload(inverse, {}) : inverse;
      await run(known, parseArgs(known, resolved.args));
    }
  };
  await run(createPerson, {
    id: person,
    display_name: 'الحاج حسن أبو علي',
    name_alt: 'Hassan',
    relationship: 'staff',
    workspaces: [{ workspace_id: shop, role_title: 'أمين المخزن' }],
  });
  return { ...bench, shop, kitchen, person, run, row, find, undo };
}

const aliasesOf = async (
  find: (table: string, where: Row) => Promise<Row[]>,
  person: string,
  now = '2026-12-29T11:00:00.000Z',
) =>
  (await find('entity_aliases', { entity_type: 'person', entity_id: person }))
    .filter((alias) => {
      const end = alias['expires_at'];
      return typeof end !== 'string' || end > now;
    })
    .map((alias) => alias['alias'])
    .sort();

describe('the commands of people (F4.4, T4.4-03)', () => {
  test('every command that runs offline is in the inventory, and the alias commands are online only', () => {
    const offline = OFFLINE_INVENTORY.filter(({ task }) => task === 'T4.4-03').map(
      ({ name }) => name,
    );
    expect(
      PERSON_COMMANDS.filter((command) => command.clientCallable).map(({ name }) => name),
    ).toEqual(offline);
    expect(addPersonAlias.clientCallable || removePersonAlias.clientCallable).toBe(false);
  });

  test('an id in upper case is the same row and the same link as in lower case', async () => {
    const { session, shop, kitchen, person, run, row } = await setUp();
    const link = personWorkspaceId(session.tenantId, person, kitchen);
    expect(personWorkspaceId(session.tenantId.toUpperCase(), person.toUpperCase(), kitchen)).toBe(
      link,
    );
    expect(link).toBe(deterministicId(session.tenantId, 'person_workspaces', person, kitchen));
    await run(linkPersonWorkspace, {
      person_id: person.toUpperCase(),
      workspace_id: kitchen.toUpperCase(),
    });
    expect(await row('person_workspaces', link)).toMatchObject({
      person_id: person,
      workspace_id: kitchen,
      deleted_at: null,
    });
    // The pair again, in the other case, is the same link.
    expect(await run(linkPersonWorkspace, { person_id: person, workspace_id: kitchen })).toEqual(
      [],
    );
    expect(
      await row('person_workspaces', personWorkspaceId(session.tenantId, person, shop)),
    ).toMatchObject({ role_title: 'أمين المخزن' });
  });

  test('a person or a business that is gone is not found, and a deleted person is not edited', async () => {
    const { newId, shop, person, run } = await setUp();
    await expect(
      run(createPerson, {
        id: newId(),
        display_name: 'كريم',
        workspaces: [{ workspace_id: newId() }],
      }),
    ).rejects.toMatchObject({ code: 'E_NOT_FOUND', fields: ['workspace_id'] });
    await expect(
      run(linkPersonWorkspace, { person_id: newId(), workspace_id: shop }),
    ).rejects.toMatchObject({ code: 'E_NOT_FOUND', fields: ['person_id'] });
    await expect(run(restorePerson, { id: newId() })).rejects.toMatchObject({
      code: 'E_NOT_FOUND',
    });
    await expect(run(relinkPersonItem, { link_id: newId() })).rejects.toMatchObject({
      code: 'E_NOT_FOUND',
      fields: ['link_id'],
    });
    await expect(run(linkPersonWorkspace, { link_id: newId() })).rejects.toMatchObject({
      code: 'E_NOT_FOUND',
      fields: ['link_id'],
    });
    await run(deletePerson, { id: person });
    await expect(
      run(updatePerson, { id: person, patch: { display_name: 'حسن' } }),
    ).rejects.toMatchObject({ code: 'E_NOT_FOUND', fields: ['people'] });
    await expect(run(deletePerson, { id: person })).rejects.toMatchObject({ code: 'E_NOT_FOUND' });
  });

  test('one undo of an edit gives back the old values', async () => {
    const { person, run, row, undo } = await setUp();
    const changes = await run(updatePerson, {
      id: person,
      patch: { display_name: 'حسن المخزن', name_alt: null, wa_id: '201012345678' },
    });
    expect(await row('people', person)).toMatchObject({ name_alt: null, wa_id: '201012345678' });
    await undo(updatePerson, changes);
    expect(await row('people', person)).toMatchObject({
      display_name: 'الحاج حسن أبو علي',
      name_alt: 'Hassan',
      wa_id: null,
    });
  });

  test('a link removed with its role comes back with it, and a link off stays off for a gone workspace', async () => {
    const { session, shop, person, run, row, undo } = await setUp();
    const link = personWorkspaceId(session.tenantId, person, shop);
    const off = await run(unlinkPersonWorkspace, { link_id: link, role_title: null });
    expect(await row('person_workspaces', link)).toMatchObject({ role_title: null });
    expect(off[0]?.after['deleted_at']).not.toBeNull();
    // Twice is once.
    expect(await run(unlinkPersonWorkspace, { person_id: person, workspace_id: shop })).toEqual([]);
    await undo(unlinkPersonWorkspace, off);
    expect(await row('person_workspaces', link)).toMatchObject({
      deleted_at: null,
      role_title: 'أمين المخزن',
    });
    // Linked again after a removal: its undo removes it once more.
    const removed = await run(unlinkPersonWorkspace, { person_id: person, workspace_id: shop });
    const again = await run(linkPersonWorkspace, {
      person_id: person,
      workspace_id: shop,
      role_title: 'محاسب',
    });
    await undo(linkPersonWorkspace, again);
    expect(await row('person_workspaces', link)).toMatchObject({ role_title: 'أمين المخزن' });
    expect((await row('person_workspaces', link))?.['deleted_at']).not.toBeNull();
    expect(removed).toHaveLength(1);
  });

  test('the names of a person and their kunya are its aliases, folded as person names', () => {
    const people = ALIASED_TABLES['people'];
    expect(people).toBeDefined();
    if (!people) return;
    expect(aliasTextsOf(people, { display_name: 'الحاج حسن أبو علي', name_alt: 'Hassan' })).toEqual(
      ['الحاج حسن أبو علي', 'أبو علي', 'Hassan'],
    );
    expect(aliasTextsOf(people, { display_name: 'كريم', name_alt: null })).toEqual(['كريم']);
    // [F4.4-AC1] one key for the spellings of one name.
    expect(aliasNormOf('person', 'الواد حسن')).toBe(aliasNormOf('person', 'حَسَن'));
    expect(aliasNormOf('person', 'الواد حسن')).toBe(aliasNormOf('person', 'حسن'));
    // A workspace's name folds without the titles of people.
    expect(aliasNormOf('workspace', 'الواد حسن')).not.toBe(aliasNormOf('workspace', 'حسن'));
  });
});

describe('a typed phone (F4.4 Behavior 3)', () => {
  test('[F4.4-AC2] "01012345678" is +201012345678', () => {
    expect(phoneFields('010 1234 5678', 'مورد')).toEqual({
      phone_e164: '+201012345678',
      notes: 'مورد',
      invalid: false,
    });
  });

  test('[F4.4-AC2] "12345" is refused, kept in the notes, and the person is still saved', async () => {
    const { newId, run, row } = await setUp();
    const fields = phoneFields('12345', null);
    expect(fields).toEqual({ phone_e164: null, notes: '12345', invalid: true });
    const id = newId();
    await run(createPerson, {
      id,
      display_name: 'كريم',
      ...{ phone_e164: fields.phone_e164, notes: fields.notes },
    });
    expect(await row('people', id)).toMatchObject({ phone_e164: null, notes: '12345' });
    // Typed again, it is not kept twice; the notes before it stay.
    expect(phoneFields('12345', 'ورشة\n12345').notes).toBe('ورشة\n12345');
    expect(phoneFields(' 999 ', 'ورشة').notes).toBe('ورشة\n999');
  });

  test('a number that would make the notes too long keeps only the warning, so the save still works', async () => {
    const full = 'x'.repeat(10_000);
    expect(phoneFields('12345', full)).toEqual({ phone_e164: null, notes: full, invalid: true });
    const { newId, run } = await setUp();
    const fields = phoneFields('12345', 'x'.repeat(9_996));
    await expect(
      run(createPerson, { id: newId(), display_name: 'كريم', notes: fields.notes }),
    ).resolves.toHaveLength(1);
    expect(fields.notes).toHaveLength(9_996);
  });

  test('an empty field clears the number', () => {
    expect(phoneFields('  ', 'x')).toEqual({ phone_e164: null, notes: 'x', invalid: false });
  });
});

describe('the other names of a person (F4.4 Behavior 2), on the server', () => {
  test('[F4.4-AC1] "الواد حسن", "Hassan" and "7assan" are added once each, and one undo takes one away', async () => {
    const { session, person, run, find, undo } = await setUp();
    const added: Change[][] = [];
    for (const alias of ['7assan', 'Hassan', 'hassan']) {
      added.push(await run(addPersonAlias, { id: person, alias }));
    }
    // «Hassan» is the same spelling as «hassan».
    expect(added.map((changes) => changes.length)).toEqual([1, 1, 0]);
    const norm = aliasNormOf('person', '7assan');
    expect(added[0]?.[0]).toMatchObject({
      entity_id: personAliasId(session.tenantId, person, norm),
      after: {
        entity_type: 'person',
        entity_id: person,
        alias: '7assan',
        alias_norm: norm,
        script: 'franco',
        source: 'user',
      },
    });
    expect(await aliasesOf(find, person)).toEqual(['7assan', 'Hassan']);
    await undo(addPersonAlias, added[0] ?? []);
    expect(await aliasesOf(find, person)).toEqual(['Hassan']);
    // Added again, the expired row lives again: one row per spelling.
    const again = await run(addPersonAlias, { id: person, alias: '7assan' });
    expect(again).toHaveLength(1);
    expect(typeof again[0]?.before?.['expires_at']).toBe('string');
    expect(again[0]?.after).toEqual({ expires_at: null });
    // Its undo gives the row back the end it had.
    await undo(addPersonAlias, again);
    expect(await aliasesOf(find, person)).toEqual(['Hassan']);
  });

  test('an alias may belong to one business, which must be live', async () => {
    const { newId, kitchen, person, run } = await setUp();
    const [change] = await run(addPersonAlias, {
      id: person,
      alias: 'حسن المطبخ',
      workspace_id: kitchen,
    });
    expect(change?.after['workspace_id']).toBe(kitchen);
    await expect(
      run(addPersonAlias, { id: person, alias: 'حسن', workspace_id: newId() }),
    ).rejects.toMatchObject({ code: 'E_NOT_FOUND', fields: ['workspace_id'] });
    // Only marks: no name to match.
    await expect(run(addPersonAlias, { id: person, alias: 'ـــ' })).rejects.toMatchObject({
      code: 'E_INVALID_ARGS',
      fields: ['alias'],
    });
  });

  test('a removed alias ends now, its undo brings it back, and a name of the person cannot be removed', async () => {
    const { newId, person, run, find, undo } = await setUp();
    await run(addPersonAlias, { id: person, alias: 'الواد حسن' });
    // Only the server writes the names of the person; here the test stands in for it.
    await run(addPersonAlias, { id: person, alias: 'Hassan' });
    const removed = await run(removePersonAlias, { id: person, alias: 'الواد  حسن' });
    expect(removed).toHaveLength(1);
    expect(await aliasesOf(find, person)).toEqual(['Hassan']);
    expect(await run(removePersonAlias, { id: person, alias: 'الواد حسن' })).toEqual([]);
    expect(await run(removePersonAlias, { id: person, alias: 'مش موجود' })).toEqual([]);
    await undo(removePersonAlias, removed);
    expect(await aliasesOf(find, person)).toEqual(['Hassan', 'الواد حسن']);
    await expect(run(removePersonAlias, { id: person, alias: 'hassan' })).rejects.toMatchObject({
      code: 'E_INVALID_ARGS',
      fields: ['alias'],
    });
    // By id, as the undo names it, the name of the person stays.
    const [hassan] = await find('entity_aliases', { alias: 'Hassan' });
    expect(await run(removePersonAlias, { alias_id: hassan?.['id'] })).toEqual([]);
    await expect(run(removePersonAlias, { alias_id: newId() })).rejects.toMatchObject({
      code: 'E_NOT_FOUND',
      fields: ['alias_id'],
    });
  });

  test('adding an old name that still has its 90 days makes it stay, and the undo gives back the end', async () => {
    const { person, run, find, undo } = await setUp();
    const [added] = await run(addPersonAlias, { id: person, alias: 'حسن الأولاني' });
    const end = '2027-03-29T10:00:00.000Z';
    // As a rename leaves an old name: routing, with an end to come.
    await run(removePersonAlias, { alias_id: added?.entity_id, expires_at: end });
    expect(await aliasesOf(find, person)).toContain('حسن الأولاني');
    const kept = await run(addPersonAlias, { id: person, alias: 'حسن الأولاني' });
    expect(kept.map(({ before, after }) => [before, after])).toEqual([
      [{ expires_at: end }, { expires_at: null }],
    ]);
    await undo(addPersonAlias, kept);
    const [row] = await find('entity_aliases', { id: added?.entity_id ?? '' });
    expect(row?.['expires_at']).toBe(end);
  });

  test('an alias of a deleted person does not come back by its undo', async () => {
    const { person, run, find, undo } = await setUp();
    const removed = await run(removePersonAlias, {
      alias_id: String(
        (await run(addPersonAlias, { id: person, alias: 'عم حسن الكبير' }))[0]?.entity_id,
      ),
    });
    await run(deletePerson, { id: person });
    await undo(removePersonAlias, removed);
    expect(await aliasesOf(find, person)).toEqual([]);
    await expect(run(addPersonAlias, { id: person, alias: 'حسونة' })).rejects.toMatchObject({
      code: 'E_NOT_FOUND',
    });
    await expect(run(removePersonAlias, { id: person, alias: 'حسونة' })).rejects.toMatchObject({
      code: 'E_NOT_FOUND',
    });
  });
});

describe('the links of items (F4.4 Behavior 8)', () => {
  test('removeItemLinks takes a link off, and relinkItem puts it back while the person is live', async () => {
    const { newId, shop, person, transact, run, row, undo } = await setUp();
    const [item, link] = [newId(), newId()];
    // The item and the person on it, as the server synced them down.
    await transact(async (repo) => {
      await repo.insert('items', {
        id: item,
        workspace_id: shop,
        type: 'task',
        status: 'todo',
        title: 'استنى حسن',
        sort_key: 'a0',
      });
      await repo.insert('item_people', {
        id: link,
        item_id: item,
        person_id: person,
        role: 'waiting_on',
      });
    });
    const off = await run(removePersonItemLinks, { link_ids: [link, newId()] });
    expect(off).toHaveLength(1);
    await undo(removePersonItemLinks, off);
    expect(await row('item_people', link)).toMatchObject({ deleted_at: null });
    // The undo of the relink takes it off again.
    await run(removePersonItemLinks, { link_ids: [link] });
    const on = await run(relinkPersonItem, { link_id: link });
    await undo(relinkPersonItem, on);
    expect((await row('item_people', link))?.['deleted_at']).not.toBeNull();
    // A deleted person gets no link back.
    await run(deletePerson, { id: person });
    expect(await run(relinkPersonItem, { link_id: link })).toEqual([]);
    // The restore brings the person back without the links: the undo of a delete puts them back one by one.
    const restored = await run(restorePerson, { id: person });
    expect((await row('item_people', link))?.['deleted_at']).not.toBeNull();
    await undo(restorePerson, restored);
    expect((await row('people', person))?.['deleted_at']).not.toBeNull();
  });
});
