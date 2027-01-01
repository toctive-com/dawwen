// SPDX-License-Identifier: AGPL-3.0-only
// The T4 check of the agent tool catalog (03-ai §7.1, E0 F0.9 "Permissions", T0.9-11) over every command of the product.
import { readFileSync } from 'node:fs';
import { COMMANDS, defineCommand, SETTINGS_GROUPS } from '@dawwen/core';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import {
  MIXED_GROUP_WRITERS,
  T4_COMMANDS,
  T4_SETTINGS_FIELDS,
  T4_TABLES,
  t4ReasonOf,
  t4ToolsIn,
  type ToolLike,
} from './forbidden.js';

/** The tables of 02-architecture §2, built or planned: one row `| \`name\` | … |` each. */
const ARCHITECTURE = readFileSync(
  new URL('../../../../docs/plan/02-architecture.md', import.meta.url),
  'utf8',
);

/** A command that writes only these columns of `user_settings`. */
const writesSettings = (columns: string[], name = 'test.settings') =>
  defineCommand({
    name,
    v: 1,
    clientCallable: false,
    args: z.strictObject({}),
    touches: { user_settings: columns },
    run: async () => {},
  });

/** A tool over each command of the product, as F3.2 would define it if nothing stopped it. */
const everyCommandAsATool: ToolLike[] = COMMANDS.map((command) => ({
  name: `tool.${command.name}`,
  command,
}));

describe('[F0.9] the agent tool catalog never holds a T4 operation (03-ai §7.1)', () => {
  test('the commands of the AI settings, keys, privacy, flags and the general settings writer are T4', () => {
    const forbidden = COMMANDS.filter((command) => t4ReasonOf({ name: 'x', command })).map(
      ({ name }) => name,
    );
    expect(forbidden.sort()).toEqual([
      'ai.setTaskConfig',
      'settings.enableDebugBodies',
      'settings.setFlag',
      'settings.setSpeechProvider',
      'settings.update',
      'settings.updateSecurity',
    ]);
  });

  test('every T4 command exists, so a rename cannot leave a gap', () => {
    const names = COMMANDS.map(({ name }) => name);
    expect(T4_COMMANDS.filter((name) => !names.includes(name))).toEqual([]);
  });

  test.each([
    'items.create',
    'items.update',
    'items.postpone',
    'items.delete',
    'tags.apply',
    'project.move',
    'people.create',
    'reminder.create',
    'workspace.create',
    'devices.setLocale',
  ])('%s, work the agent is for, is not T4', (name) => {
    const command = COMMANDS.find((one) => one.name === name);
    if (!command) throw new Error(`${name} is not a command of the product`);
    expect(t4ReasonOf({ name, command })).toBeUndefined();
  });

  test('a catalog made of every command is refused, naming each T4 tool', () => {
    const reasons = t4ToolsIn(everyCommandAsATool);
    expect(reasons).toHaveLength(T4_COMMANDS.length);
    expect(reasons).toContain('tool.ai.setTaskConfig runs ai.setTaskConfig, a T4 command');
  });

  test.each([
    ['tenant_secrets', 'API keys'],
    ['ai_task_config', 'AI config'],
    ['ai_budgets', 'the budget'],
    ['retention_policies', 'privacy'],
    ['whatsapp_channels', 'adapter enablement'],
    ['users', 'the account'],
    ['auth_challenges', 'the account'],
    ['auth_verifications', 'the account'],
    ['data_exports', 'data export'],
    ['import_jobs', 'data import'],
    ['deletion_requests', 'account deletion'],
  ])('a new command that writes %s (%s) is T4 whatever its name', (table) => {
    const command = defineCommand({
      name: 'test.harmless',
      v: 1,
      clientCallable: false,
      args: z.strictObject({}),
      touches: { [table]: ['id_like'] },
      run: async () => {},
    });
    expect(t4ReasonOf({ name: 'test.tool', command })).toBe(
      `test.tool writes ${table}, a T4 table`,
    );
  });

  test.each(['security_prefs', 'feature_flags'])(
    'a new command that writes user_settings.%s is T4; one that writes time_prefs is not',
    (column) => {
      expect(
        t4ReasonOf({ name: 'setup.apply', command: writesSettings(['time_prefs', column]) }),
      ).toBe(`setup.apply writes user_settings.${column}, a T4 setting`);
      expect(
        t4ReasonOf({ name: 'setup.apply', command: writesSettings(['time_prefs']) }),
      ).toBeUndefined();
    },
  );

  test('every T4 table is a table of 02-architecture, built or planned', () => {
    const missing = T4_TABLES.filter((table) => !ARCHITECTURE.includes(`| \`${table}\` |`));
    expect(missing).toEqual([]);
  });

  test('every T4 field of a mixed group exists in the settings groups of core', () => {
    for (const [group, fields] of Object.entries(T4_SETTINGS_FIELDS)) {
      expect(Object.keys(SETTINGS_GROUPS), group).toContain(group);
      const known = Object.keys(SETTINGS_GROUPS[group as keyof typeof SETTINGS_GROUPS]);
      expect(
        fields.filter((field) => !known.includes(field)),
        group,
      ).toEqual([]);
    }
  });

  test.each(['ai_prefs', 'notify_prefs'])(
    'a new command that writes user_settings.%s is T4 unless it is a reviewed writer',
    (column) => {
      const fields = (T4_SETTINGS_FIELDS[column] ?? []).join(', ');
      expect(t4ReasonOf({ name: 'voice.set', command: writesSettings([column]) })).toBe(
        `voice.set writes user_settings.${column}, which holds T4 settings (${fields})`,
      );
      // No command is a reviewed writer yet; each one that joins needs its own test.
      expect(MIXED_GROUP_WRITERS).toEqual([]);
    },
  );

  test('a read tool runs no command and is never T4 by this check', () => {
    expect(t4ReasonOf({ name: 'items.list' })).toBeUndefined();
  });
});
