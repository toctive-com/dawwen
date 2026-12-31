// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { createMemoryBench } from '../../test/memory-repo.js';
import { type AnyCommand, defineCommand } from '../commands/define.js';
import { CommandError } from '../commands/errors.js';
import { executeCommand } from '../commands/execute.js';
import { OFFLINE_INVENTORY } from '../commands/offline-inventory.js';
import { COMMANDS, resolveUpload } from '../commands/registry.js';
import type { Json, Row } from '../commands/repo.js';
import { updateSettings } from '../settings/update.js';
import {
  cancelReminder,
  createReminder,
  RECOMPUTE_TOUCHES,
  recomputeReminders,
  REMINDER_COMMANDS,
  restoreReminder,
  rulesMovedBy,
  snoozeReminder,
  unsnoozeReminder,
  updateReminder,
} from './commands.js';
import { reminderRuns } from './contract.js';

const NOW = '2026-12-19T10:00:00.000Z';
const DUE_AT = '2026-12-21T15:00:00.000Z';

/**
 * A command that changes an item's due and recomputes its reminders in the same change, as `items.postpone` (T5.3-01)
 * and the due editor (T4.2-17) will. Only for these tests.
 */
const setDue = defineCommand({
  name: 'test.setDue',
  v: 1,
  clientCallable: false,
  args: z.strictObject({
    id: z.string(),
    due_at: z.string().nullable(),
    due_date: z.string().nullable(),
    due_precision: z.enum(['exact', 'day']).nullable(),
  }),
  touches: { items: ['due_at', 'due_date', 'due_precision'], ...RECOMPUTE_TOUCHES },
  run: async (context, { id, ...due }) => {
    await context.lock('items', id);
    await context.update('items', id, due);
    await recomputeReminders(context, { item_id: id });
  },
});

async function setUp(due: Row = { due_at: DUE_AT, due_precision: 'exact' }) {
  const bench = createMemoryBench();
  const [workspace, item] = [bench.newId(), bench.newId()];
  await bench.transact(async (repo) => {
    await repo.insert('workspaces', {
      id: workspace,
      name: 'Shop',
      kind: 'business',
      sort_key: 'a0',
    });
    await repo.insert('items', {
      id: item,
      workspace_id: workspace,
      type: 'task',
      status: 'todo',
      title: 'كلم المورد',
      sort_key: 'a0',
      ...due,
    });
  });
  const run = (command: AnyCommand, args: unknown, now = NOW) =>
    bench.transact((repo) =>
      executeCommand(command, args as never, { repo, session: bench.session, now: new Date(now) }),
    );
  const reminder = (id: string) => bench.transact((repo) => repo.get('reminders', id));
  const setStatus = (id: string, status: string) =>
    bench.transact((repo) => repo.update('reminders', id, { status }));
  const refusal = (work: Promise<unknown>) =>
    work.then(
      () => 'no refusal',
      (error: unknown) => (error instanceof CommandError ? error.code : String(error)),
    );
  return { bench, item, run, reminder, setStatus, refusal, newId: bench.newId };
}

describe('the reminder commands (F4.3 Behaviors 4 and 7, T4.3-03)', () => {
  test('all run offline and are in the inventory with their task', () => {
    expect(REMINDER_COMMANDS.every(({ clientCallable }) => clientCallable)).toBe(true);
    expect(
      OFFLINE_INVENTORY.filter(({ task }) => task === 'T4.3-03').map(({ name }) => name),
    ).toEqual(REMINDER_COMMANDS.map(({ name }) => name));
    for (const command of REMINDER_COMMANDS) {
      expect(COMMANDS).toContain(command);
      expect(reminderRuns()[command.name]?.length).toBeGreaterThan(0);
    }
  });

  test('a device never names the status: only the server fires', () => {
    for (const args of [
      { name: 'reminder.update', v: 1, args: { id: NOW, patch: { status: 'fired' } } },
      { name: 'reminder.create', v: 1, args: { status: 'fired' } },
    ]) {
      expect(() => resolveUpload(args, { reminders: ['status'] })).toThrow('E_SERVER_OWNED');
    }
  });

  test('create evaluates fire_at; a second create of the same id is refused and leaves one reminder', async () => {
    const { run, item, reminder, refusal, newId } = await setUp();
    const id = newId();
    const args = { id, item_id: item, rule: 'relative_to_due', offset_min: 15 };
    await run(createReminder, args);
    expect(await reminder(id)).toMatchObject({
      fire_at: '2026-12-21T14:45:00.000Z',
      status: 'scheduled',
    });
    expect(await refusal(run(createReminder, args))).toBe('E_ALREADY_EXISTS');
    expect(await refusal(run(createReminder, { ...args, id: id.toUpperCase() }))).toBe(
      'E_ALREADY_EXISTS',
    );
  });

  test('create on a deleted item is not found', async () => {
    const { bench, run, item, refusal, newId } = await setUp();
    await bench.transact((repo) => repo.update('items', item, { deleted_at: NOW }));
    expect(
      await refusal(run(createReminder, { id: newId(), item_id: item, rule: 'relative_to_due' })),
    ).toBe('E_NOT_FOUND');
  });

  test('the inverses: create → cancel, cancel → restore, snooze → the snooze before or unsnooze', () => {
    const id = '01900000-0000-7000-8000-00000000abcd';
    const change = (before: Row | null) => ({
      entity_type: 'reminders',
      entity_id: id,
      before,
      after: {},
    });
    expect(createReminder.invert?.(change(null))).toEqual({
      name: 'reminder.cancel',
      v: 1,
      args: { id },
    });
    expect(cancelReminder.invert?.(change({ status: 'scheduled' }))).toEqual({
      name: 'reminder.restore',
      v: 1,
      args: { id },
    });
    expect(restoreReminder.invert?.(change({ status: 'cancelled' }))).toEqual({
      name: 'reminder.cancel',
      v: 1,
      args: { id },
    });
    expect(snoozeReminder.invert?.(change({ status: 'scheduled', snoozed_until: null }))).toEqual({
      name: 'reminder.unsnooze',
      v: 1,
      args: { id },
    });
    expect(snoozeReminder.invert?.(change({ snoozed_until: '2026-12-21T07:00:00.000Z' }))).toEqual({
      name: 'reminder.snooze',
      v: 1,
      args: { id, until: '2026-12-21T07:00:00.000Z' },
    });
    expect(unsnoozeReminder.invert?.(change({ status: 'snoozed', snoozed_until: NOW }))).toEqual({
      name: 'reminder.snooze',
      v: 1,
      args: { id, until: NOW },
    });
    expect(
      updateReminder.invert?.(change({ rule: 'absolute', offset_min: null, fire_at: NOW })),
    ).toEqual({
      name: 'reminder.update',
      v: 1,
      args: { id, patch: { rule: 'absolute', offset_min: null, fire_at: NOW } },
    });
    // Every inverse is an upload a device could make.
    for (const inverse of [
      createReminder.invert?.(change(null)),
      cancelReminder.invert?.(change({})),
    ]) {
      expect(() =>
        resolveUpload(inverse as { name: string; v: number; args: Json }, {
          reminders: ['status'],
        }),
      ).not.toThrow();
    }
  });

  test('the undo of a change that woke a fired reminder says so, and only then', () => {
    const id = '01900000-0000-7000-8000-00000000abcd';
    const change = (before: Row) => ({
      entity_type: 'reminders',
      entity_id: id,
      before,
      after: {},
    });
    expect(snoozeReminder.invert?.(change({ status: 'fired', snoozed_until: null }))).toEqual({
      name: 'reminder.unsnooze',
      v: 1,
      args: { id, undo_fired: true },
    });
    expect(updateReminder.invert?.(change({ fire_at: NOW, status: 'fired' }))).toEqual({
      name: 'reminder.update',
      v: 1,
      args: { id, patch: { fire_at: NOW }, undo_fired: true },
    });
    expect(updateReminder.invert?.(change({ fire_at: NOW }))).toEqual({
      name: 'reminder.update',
      v: 1,
      args: { id, patch: { fire_at: NOW } },
    });
    // A device may send it: it is no status, and it can only make a reminder wait for nothing.
    expect(() =>
      resolveUpload(
        { name: 'reminder.unsnooze', v: 1, args: { id, undo_fired: true } },
        { reminders: ['status'] },
      ),
    ).not.toThrow();
  });

  test('undo_fired leaves a reminder that does not wait as it is', async () => {
    const { run, item, reminder, newId } = await setUp();
    const id = newId();
    await run(createReminder, {
      id,
      item_id: item,
      rule: 'absolute',
      fire_at: '2026-12-21T14:00:00.000Z',
    });
    await run(cancelReminder, { id });
    expect(await run(unsnoozeReminder, { id, undo_fired: true })).toEqual([]);
    expect(
      await run(updateReminder, {
        id,
        patch: { fire_at: '2026-12-21T15:00:00.000Z' },
        undo_fired: true,
      }),
    ).toHaveLength(1);
    expect(await reminder(id)).toMatchObject({ status: 'cancelled' });
  });

  test('rulesMovedBy: only the rules a settings change can move', () => {
    const base: Row = { timezone: 'Africa/Cairo', location_lat: null, location_lng: null };
    expect(rulesMovedBy(base, { ...base, theme: 'dark' })).toEqual([]);
    expect(rulesMovedBy(base, { ...base, timezone: 'Asia/Dubai' })).toEqual([
      'absolute',
      'relative_to_due',
      'prayer_anchor',
    ]);
    expect(rulesMovedBy(base, { ...base, location_lat: 24.09, location_lng: 32.9 })).toEqual([
      'prayer_anchor',
    ]);
    expect(rulesMovedBy(base, { ...base, planning_prefs: { v: 1, brief_time: '09:30' } })).toEqual([
      'relative_to_due',
    ]);
    // Another planning field moves nothing.
    expect(rulesMovedBy(base, { ...base, planning_prefs: { v: 1, slack_pct: 30 } })).toEqual([]);
  });

  test('a snoozed reminder keeps the time of its rule; a cancelled one cannot be snoozed', async () => {
    const { run, item, reminder, refusal, newId } = await setUp();
    const id = newId();
    await run(createReminder, {
      id,
      item_id: item,
      rule: 'absolute',
      fire_at: '2026-12-21T14:00:00.000Z',
    });
    await run(snoozeReminder, { id, until: '2026-12-21T14:10:00.000Z' });
    expect(await reminder(id)).toMatchObject({
      fire_at: '2026-12-21T14:00:00.000Z',
      status: 'snoozed',
      snoozed_until: '2026-12-21T14:10:00.000Z',
    });
    await run(cancelReminder, { id });
    expect(await refusal(run(snoozeReminder, { id, until: NOW }))).toBe('E_STATUS_TRANSITION');
    // Restored, it is snoozed again until the same moment.
    await run(restoreReminder, { id });
    expect(await reminder(id)).toMatchObject({
      status: 'snoozed',
      snoozed_until: '2026-12-21T14:10:00.000Z',
    });
  });

  test('a fired reminder can be snoozed (the notification button), and is not cancelled', async () => {
    const { run, item, reminder, setStatus, newId } = await setUp();
    const id = newId();
    await run(createReminder, {
      id,
      item_id: item,
      rule: 'absolute',
      fire_at: '2026-12-19T09:00:00.000Z',
    });
    await setStatus(id, 'fired');
    expect(await run(cancelReminder, { id })).toEqual([]);
    await run(snoozeReminder, { id, until: '2026-12-19T10:10:00.000Z' });
    expect(await reminder(id)).toMatchObject({ status: 'snoozed' });
  });

  test('update: a new time arms a fired reminder; a prayer anchor keeps its day when its offset changes', async () => {
    const { run, item, reminder, setStatus, refusal, newId } = await setUp();
    const [clock, prayer] = [newId(), newId()];
    await run(createReminder, {
      id: clock,
      item_id: item,
      rule: 'absolute',
      fire_at: '2026-12-19T09:00:00.000Z',
    });
    await setStatus(clock, 'fired');
    await run(updateReminder, { id: clock, patch: { fire_at: '2026-12-19T12:00:00.000Z' } });
    expect(await reminder(clock)).toMatchObject({
      status: 'scheduled',
      fire_at: '2026-12-19T12:00:00.000Z',
    });

    // «قبل الفجر بساعتين» on the due day (21 December), then «بعد الفجر بربع ساعة» of the same day.
    await run(createReminder, {
      id: prayer,
      item_id: item,
      rule: 'prayer_anchor',
      anchor: 'fajr',
      offset_min: -120,
    });
    expect(await reminder(prayer)).toMatchObject({ fire_at: '2026-12-21T01:14:00.000Z' });
    await run(updateReminder, { id: prayer, patch: { offset_min: 15 } });
    expect(await reminder(prayer)).toMatchObject({ fire_at: '2026-12-21T03:29:00.000Z' });
    await run(updateReminder, { id: prayer, patch: { anchor: 'isha', offset_min: 600 } });
    expect(await reminder(prayer)).toMatchObject({ fire_at: '2026-12-22T02:23:00.000Z' });
    // The merged columns must still fit the rule.
    expect(
      await refusal(run(updateReminder, { id: prayer, patch: { rule: 'relative_to_due' } })),
    ).toBe('E_INVALID_ARGS');
  });

  test('[F4.3] changing the due recomputes the dependent reminders in the same change', async () => {
    const { run, item, reminder, setStatus, newId } = await setUp();
    const [relative, absolute, anchored, done] = [newId(), newId(), newId(), newId()];
    await run(createReminder, {
      id: relative,
      item_id: item,
      rule: 'relative_to_due',
      offset_min: 30,
    });
    await run(createReminder, {
      id: absolute,
      item_id: item,
      rule: 'absolute',
      fire_at: '2026-12-20T06:00:00.000Z',
    });
    await run(createReminder, {
      id: anchored,
      item_id: item,
      rule: 'prayer_anchor',
      anchor: 'asr',
      offset_min: 0,
    });
    await run(createReminder, { id: done, item_id: item, rule: 'relative_to_due', offset_min: 60 });
    await setStatus(done, 'fired');

    const changes = await run(setDue, {
      id: item,
      due_at: '2026-12-24T15:00:00.000Z',
      due_date: null,
      due_precision: 'exact',
    });
    expect(
      changes
        .filter(({ entity_type }) => entity_type === 'reminders')
        .map(({ entity_id }) => entity_id)
        .sort(),
    ).toEqual([relative, done].sort());
    expect(await reminder(relative)).toMatchObject({
      fire_at: '2026-12-24T14:30:00.000Z',
      status: 'scheduled',
    });
    // The one that fired before the old due arms again for the new one.
    expect(await reminder(done)).toMatchObject({
      fire_at: '2026-12-24T14:00:00.000Z',
      status: 'scheduled',
    });
    expect(await reminder(absolute)).toMatchObject({ fire_at: '2026-12-20T06:00:00.000Z' });
    expect(await reminder(anchored)).toMatchObject({ fire_at: '2026-12-21T12:41:00.000Z' });

    // A day-precision due: brief_time on that day. No due: the dependent reminder is cancelled.
    await run(setDue, { id: item, due_at: null, due_date: '2026-12-26', due_precision: 'day' });
    expect(await reminder(relative)).toMatchObject({ fire_at: '2026-12-26T05:30:00.000Z' });
    await run(setDue, { id: item, due_at: null, due_date: null, due_precision: null });
    expect(await reminder(relative)).toMatchObject({ status: 'cancelled' });
    expect(await reminder(absolute)).toMatchObject({ status: 'scheduled' });
  });

  test('[F4.3] a zone or place change recomputes waiting reminders; other settings leave them', async () => {
    const { run, item, reminder, newId } = await setUp();
    const [absolute, anchored, snoozed] = [newId(), newId(), newId()];
    await run(createReminder, {
      id: absolute,
      item_id: item,
      rule: 'absolute',
      fire_at: '2026-12-21T16:00:00.000Z',
    });
    await run(createReminder, {
      id: anchored,
      item_id: item,
      rule: 'prayer_anchor',
      anchor: 'maghrib',
      offset_min: 15,
    });
    await run(createReminder, {
      id: snoozed,
      item_id: item,
      rule: 'absolute',
      fire_at: '2026-12-20T06:00:00.000Z',
    });
    await run(snoozeReminder, { id: snoozed, until: '2026-12-20T07:00:00.000Z' });

    expect(await run(updateSettings, { group: 'general', patch: { theme: 'dark' } })).toHaveLength(
      1,
    );
    expect(
      await run(updateSettings, { group: 'notify_prefs', patch: { push_max_per_day: 10 } }),
    ).toHaveLength(1);

    // To Aswan: the anchor takes Aswan's Maghrib (17:06) of the same day; the clock reminder stays.
    await run(updateSettings, {
      group: 'general',
      patch: { location_lat: 24.09, location_lng: 32.9 },
    });
    expect(await reminder(anchored)).toMatchObject({ fire_at: '2026-12-21T15:21:00.000Z' });
    expect(await reminder(absolute)).toMatchObject({ fire_at: '2026-12-21T16:00:00.000Z' });

    // To Riyadh (UTC+3): 18:00 stays 18:00 there, also for a snoozed one, whose snooze stays.
    await run(updateSettings, { group: 'general', patch: { timezone: 'Asia/Riyadh' } });
    expect(await reminder(absolute)).toMatchObject({ fire_at: '2026-12-21T15:00:00.000Z' });
    expect(await reminder(snoozed)).toMatchObject({
      fire_at: '2026-12-20T05:00:00.000Z',
      status: 'snoozed',
      snoozed_until: '2026-12-20T07:00:00.000Z',
    });
  });

  test('replayed on the server later, a snooze keeps the moment of the press', async () => {
    const { run, item, reminder, newId } = await setUp();
    const id = newId();
    await run(createReminder, {
      id,
      item_id: item,
      rule: 'absolute',
      fire_at: '2026-12-19T09:00:00.000Z',
    });
    await run(
      snoozeReminder,
      { id, until: '2026-12-19T09:10:00.000Z' },
      '2026-12-19T13:00:00.000Z',
    );
    expect(await reminder(id)).toMatchObject({ snoozed_until: '2026-12-19T09:10:00.000Z' });
  });
});
