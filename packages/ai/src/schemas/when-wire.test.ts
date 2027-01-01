// SPDX-License-Identifier: AGPL-3.0-only
// 03-ai §5.4.4: `WhenSpecWire` passes the strict-mode rules of every provider and adds no union, so `extract.items`
// (which holds it up to twice per item) stays within Anthropic's 16 and Claude Haiku stays in the chain.
import { whenSpecWireSchema } from '@dawwen/core';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { countUnions, strictSchema } from '../client/schema.js';

describe('whenSpecWireSchema', () => {
  test('is strict-mode valid and has no union, alone or twice inside an item list', () => {
    expect(countUnions(strictSchema(whenSpecWireSchema))).toBe(0);
    const items = z.object({
      items: z.array(z.object({ when: whenSpecWireSchema, remind_at: whenSpecWireSchema })),
    });
    expect(countUnions(strictSchema(items))).toBe(0);
  });
});
