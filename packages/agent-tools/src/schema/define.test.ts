// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { defineToolSchema, type PreviewContext, riskOf, type ToolSchema } from './define.js';
import { bulkAbove } from './risk.js';

const completeSchema = {
  name: 'items.complete',
  description: 'Mark items done. e.g. «خلّص تاسك المورد»',
  input: z.strictObject({ item_ids: z.array(z.string()).min(1).max(200) }),
  tier: 'write',
  risk: ({ item_ids }) => bulkAbove(item_ids.length),
  describe: ({ item_ids }, { t }) => t('tools.items.complete', { count: item_ids.length }),
  scope: 'workspace',
} satisfies ToolSchema<'items.complete', z.ZodObject<{ item_ids: z.ZodArray<z.ZodString> }>>;

const complete = defineToolSchema(completeSchema);
const here = { workspaceId: 'w1' };
const ids = (count: number) => ({ item_ids: Array.from({ length: count }, (_, i) => `i${i}`) });

describe('[F3.2] defineToolSchema', () => {
  test('keeps the name, input, tier, preview and scope, frozen', () => {
    expect(complete.name).toBe('items.complete');
    expect(complete.input).toBe(completeSchema.input);
    expect(complete.tier).toBe('write');
    expect(complete.scope).toBe('workspace');
    expect(Object.isFrozen(complete)).toBe(true);
  });

  test.each(['search', 'items.list', 'items.bulk_update', 'plan.energy_checkin', 'tools.run'])(
    'accepts the canonical name %s',
    (name) => {
      expect(defineToolSchema({ ...completeSchema, name }).name).toBe(name);
    },
  );

  test.each([
    'Items.complete',
    'items.Complete',
    'items.setStatus',
    'items__complete',
    'items.complete.all',
    'items.',
    '.complete',
    'items.bulk__update',
    'items.bulk_',
    'items-complete',
    '',
  ])('refuses the name %j', (name) => {
    expect(() => defineToolSchema({ ...completeSchema, name })).toThrow(/family\.action/);
  });

  test('refuses an input that is not a strict object', () => {
    for (const input of [
      z.object({ item_ids: z.array(z.string()) }),
      z.looseObject({ item_ids: z.array(z.string()) }),
      z.array(z.string()),
      z.string(),
    ]) {
      expect(() => defineToolSchema({ ...completeSchema, input } as never)).toThrow(
        /strict zod object/,
      );
    }
  });

  test('refuses a tier that is not a risk level, T4 included', () => {
    for (const tier of ['T4', 'forbidden', 'admin']) {
      expect(() => defineToolSchema({ ...completeSchema, tier } as never)).toThrow(/risk level/);
    }
  });

  test.each([undefined, '', '  '])('refuses the description %j', (description) => {
    expect(() => defineToolSchema({ ...completeSchema, description } as never)).toThrow(
      /description is missing/,
    );
  });

  test('refuses an unknown scope and a missing preview', () => {
    expect(() => defineToolSchema({ ...completeSchema, scope: 'global' } as never)).toThrow(
      /scope/,
    );
    expect(() => defineToolSchema({ ...completeSchema, describe: undefined } as never)).toThrow(
      /describe/,
    );
  });

  test('[F3.2] keeps the owner feature and milestone of the catalog, given together and well formed', () => {
    const owned = defineToolSchema({ ...completeSchema, owner: 'F3.2', milestone: 'M2' });
    expect([owned.owner, owned.milestone]).toEqual(['F3.2', 'M2']);
    expect(() => defineToolSchema({ ...completeSchema, owner: 'F3.2' })).toThrow(/together/);
    expect(() => defineToolSchema({ ...completeSchema, milestone: 'M2' })).toThrow(/together/);
    expect(() =>
      defineToolSchema({ ...completeSchema, owner: 'E3' as never, milestone: 'M2' }),
    ).toThrow(/not a feature/);
    expect(() =>
      defineToolSchema({ ...completeSchema, owner: 'F3.2', milestone: 'm2' as never }),
    ).toThrow(/not like M2/);
  });

  test('describe renders the preview through the caller’s translator (ar/en)', () => {
    const seen: unknown[] = [];
    const context = (locale: 'ar' | 'en'): PreviewContext => ({
      locale,
      t: (key, values) => {
        seen.push([locale, key, values]);
        return locale === 'ar'
          ? `خلّص ${String(values?.['count'])}`
          : `Complete ${String(values?.['count'])}`;
      },
    });
    expect(complete.describe(ids(3), context('ar'))).toBe('خلّص 3');
    expect(complete.describe(ids(3), context('en'))).toBe('Complete 3');
    expect(seen).toEqual([
      ['ar', 'tools.items.complete', { count: 3 }],
      ['en', 'tools.items.complete', { count: 3 }],
    ]);
  });
});

describe('[F3.2] riskOf: the tier is the default, risk only escalates', () => {
  test('[F3.2-AC2] items.complete with 6 ids is bulk, with 5 a write', () => {
    expect(riskOf(complete, ids(5), here)).toBe('write');
    expect(riskOf(complete, ids(6), here)).toBe('bulk');
  });

  test('a tool without risk has its tier', () => {
    const { risk: _omitted, ...plain } = completeSchema;
    expect(riskOf(defineToolSchema({ ...plain, tier: 'bulk' }), ids(1), here)).toBe('bulk');
  });

  test('a risk function that returns less than the tier cannot lower it', () => {
    const lowering = defineToolSchema({ ...completeSchema, tier: 'bulk', risk: () => 'read' });
    expect(riskOf(lowering, ids(1), here)).toBe('bulk');
  });

  test('risk sees the conversation workspace', () => {
    const move = defineToolSchema({
      ...completeSchema,
      name: 'items.move',
      input: z.strictObject({ workspace_id: z.string() }),
      risk: ({ workspace_id }, { workspaceId }) =>
        workspace_id === workspaceId ? 'write' : 'bulk',
      describe: () => '',
    });
    expect(riskOf(move, { workspace_id: 'w1' }, here)).toBe('write');
    expect(riskOf(move, { workspace_id: 'w2' }, here)).toBe('bulk');
  });

  test('a risk function that returns something else throws, rather than guess a level', () => {
    const broken = defineToolSchema({ ...completeSchema, risk: () => 'T4' as never });
    expect(() => riskOf(broken, ids(1), here)).toThrow(/risk returned T4/);
  });
});
