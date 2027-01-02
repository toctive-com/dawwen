// SPDX-License-Identifier: AGPL-3.0-only
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { type AnyToolSchema, defineToolSchema, TOOL_SCHEMAS } from '@dawwen/agent-tools/schema';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import {
  catalogProblems,
  compareCatalog,
  parseCatalog,
  renderToolsDoc,
  retiredNameUses,
} from './tool-catalog.js';

const ROOT = resolve(import.meta.dirname, '../..');

const table = (...rows: string[]) =>
  [
    '## F3.2 Tool layer',
    '',
    '| Tool | Risk | Owner feature | Implemented in | M | Notes |',
    '|---|---|---|---|---|---|',
    ...rows,
    '',
    'After the table.',
  ].join('\n');

/** A tool with no catalog metadata, like a test-only schema. */
const unowned = (name: string, extra: Partial<AnyToolSchema> = {}) =>
  defineToolSchema({
    name,
    description: 'A test tool. e.g. «جرّب»',
    input: z.strictObject({}),
    tier: 'write',
    describe: () => name,
    scope: 'workspace',
    ...extra,
  });

const tool = (name: string, extra: Partial<AnyToolSchema> = {}) =>
  unowned(name, { owner: 'F4.2', milestone: 'M2', ...extra });

describe('[F3.2] parseCatalog', () => {
  test('reads one entry per tool, a risk part per tool or one for all, the first owner feature', () => {
    const { entries } = parseCatalog(
      table(
        '| `projects.list` / `projects.create` / `projects.update` | read / write / write (archive = bulk) | F4.2 | T4.2-11 | M2 | |',
        '| `people.get` | read | F4.4 (dossier F3.6) | T4.4-09, T3.6-01 | M2 | |',
        '| `reminders.set` / `reminders.cancel` | write | F4.3 | T3.2-06 | M2 | |',
        '| `people.create` / `people.update` | write (create: always confirm, D-050) / write | F4.4 | T4.4-09 | M2 | |',
        "| `tools.run` | the target tool's tier | F3.2 | T3.2-90 | M2 | |",
        '| `delegations.follow_up` | external | F8.3 / F9.5 | T8.3-04 | M4 | |',
      ),
    );
    expect(
      entries.map(({ name, tier, owner, milestone }) => [name, tier, owner, milestone]),
    ).toEqual([
      ['projects.list', 'read', 'F4.2', 'M2'],
      ['projects.create', 'write', 'F4.2', 'M2'],
      ['projects.update', 'write', 'F4.2', 'M2'],
      ['people.get', 'read', 'F4.4', 'M2'],
      ['reminders.set', 'write', 'F4.3', 'M2'],
      ['reminders.cancel', 'write', 'F4.3', 'M2'],
      ['people.create', 'write', 'F4.4', 'M2'],
      ['people.update', 'write', 'F4.4', 'M2'],
      ['tools.run', null, 'F3.2', 'M2'],
      ['delegations.follow_up', 'external', 'F8.3', 'M4'],
    ]);
    expect(entries[0]?.line).toBe(5);
  });

  test('collects the names a row retired, not the names it mentions', () => {
    const { retired } = parseCatalog(
      table(
        '| `tags.apply` / `tags.remove` | write | F4.2 | T4.2-11 | M2 | Canonical name (was `tags.add` here) |',
        '| `plan.commit_week` | bulk | F6.1 | T6.1-09 | M3 | Canonical name (F6.1 wrote `plans.commit_week`; namespace is `plan.*`) |',
        "| `workspaces.switch` | read | F4.1 | T4.1-09 | M2 | Sets `agent_conversations.workspace_id`. Replaces `context.set_workspace` and F4.1's `workspace.switch` |",
        '| `items.set_status` | write | F4.2 | T4.2-11 | M2 | `items.complete`/`items.reopen` are shortcuts |',
      ),
    );
    expect(retired).toEqual([
      { name: 'tags.add', canonical: 'tags.apply' },
      { name: 'plans.commit_week', canonical: 'plan.commit_week' },
      { name: 'context.set_workspace', canonical: 'workspaces.switch' },
      { name: 'workspace.switch', canonical: 'workspaces.switch' },
    ]);
  });

  test('refuses a row it cannot read rather than skip it', () => {
    expect(() => parseCatalog('no table')).toThrow('The F3.2 catalog table is missing');
    expect(() =>
      parseCatalog(
        table(
          '| `items.complete` / `items.reopen` / `items.postpone` | write / bulk | F3.2 | T3.2-04 | M2 | |',
        ),
      ),
    ).toThrow(/:5: the risk has 2 parts for 3 tools/);
    expect(() => parseCatalog(table('| `a.b` | read | E3 | T | M2 | |'))).toThrow(
      /names no feature/,
    );
    expect(() => parseCatalog(table('| `a.b` | read | F3.2 | T | later | |'))).toThrow(
      /"later" is not a milestone/,
    );
    expect(() => parseCatalog(table('| no tool | read | F3.2 | T | M2 | |'))).toThrow(
      /names no tool/,
    );
  });
});

describe('[F3.2] compareCatalog', () => {
  const { entries } = parseCatalog(
    table(
      '| `tags.apply` / `tags.remove` | write | F4.2 | T4.2-11 | M2 | |',
      '| `plan.commit_week` | bulk | F6.1 | T6.1-09 | M3 | |',
    ),
  );

  test('a registry that matches its rows passes; a catalog row with no tool yet is allowed', () => {
    expect(compareCatalog([tool('tags.apply'), tool('tags.remove')], entries)).toEqual([]);
    expect(compareCatalog([], entries)).toEqual([]);
  });

  test('fails a registered tool with no row, or a row that differs in risk, owner or milestone', () => {
    expect(
      compareCatalog(
        [
          tool('tags.add'),
          tool('tags.apply', { tier: 'bulk' }),
          tool('tags.remove', { owner: 'F3.2', milestone: 'M3' }),
          unowned('plan.commit_week', { tier: 'bulk' }),
        ],
        entries,
      ),
    ).toEqual([
      'tags.add is registered but has no row in the F3.2 catalog',
      'tags.apply (docs/plan/features/E3-agent.md:5): the catalog says risk write, the tool bulk',
      'tags.remove (docs/plan/features/E3-agent.md:5): the catalog says owner F4.2, the tool F3.2',
      'tags.remove (docs/plan/features/E3-agent.md:5): the catalog says milestone M2, the tool M3',
      'plan.commit_week (docs/plan/features/E3-agent.md:6): the tool has no owner and milestone; the catalog says F6.1 M3',
    ]);
  });

  test('fails a tool the catalog lists twice', () => {
    const twice = parseCatalog(
      table(
        '| `tags.apply` | write | F4.2 | T | M2 | |',
        '| `tags.apply` | write | F4.2 | T | M2 | |',
      ),
    );
    expect(compareCatalog([], twice.entries)).toEqual([
      'tags.apply is in the catalog twice (lines 5 and 6)',
    ]);
  });
});

describe('[F3.2] retiredNameUses', () => {
  const retired = [{ name: 'tags.add', canonical: 'tags.apply' }];

  test('fails a feature doc line that still uses a retired name, and keeps rename notes', () => {
    const text = [
      'The agent calls `tags.add` on the items.',
      'The tool is `tags.apply` (it was `tags.add`).',
      '`tags.add` is retired.',
      'A name that only starts the same: `tags.added`.',
    ].join('\n');
    expect(retiredNameUses([{ file: 'E4.md', text }], retired)).toEqual([
      'E4.md:1: `tags.add` is retired; the catalog name is `tags.apply`',
    ]);
  });
});

describe('[F3.2] the product catalog', () => {
  test('the registry equals the F3.2 table (name, risk, owner feature, milestone) and no feature doc uses a retired name', () => {
    const { catalog, problems } = catalogProblems(ROOT, TOOL_SCHEMAS.all);
    expect(problems).toEqual([]);
    expect(catalog.retired.map(({ name }) => name)).toEqual(
      expect.arrayContaining(['tags.add', 'people.list', 'plan.propose', 'plans.commit_week']),
    );
  });

  test('every registered tool carries its owner feature and milestone', () => {
    for (const schema of TOOL_SCHEMAS.all) {
      expect(schema.owner, schema.name).toMatch(/^F[0-9]+\.[0-9]+$/);
      expect(schema.milestone, schema.name).toMatch(/^M[0-9]+$/);
    }
  });

  test('docs/dev/tools.md is the reference of the registry (run `pnpm tool-catalog`)', () => {
    const { catalog } = catalogProblems(ROOT, TOOL_SCHEMAS.all);
    expect(readFileSync(resolve(ROOT, 'docs/dev/tools.md'), 'utf8')).toBe(
      renderToolsDoc(TOOL_SCHEMAS.all, catalog.entries),
    );
  });
});
