// SPDX-License-Identifier: AGPL-3.0-only
import { createHash } from 'node:crypto';
import { describe, expect, test } from 'vitest';
import { argsHashOf, idempotencyKeyOf, toolCallIdOf } from './keys.js';

const position = { conversationId: 'c1', messageId: 'm1', index: 0 };
const tenant = '01900000-0000-7000-8000-000000000001';

describe('[F3.2] the identity of a tool call (02 §5.4)', () => {
  test('the key is sha256(conversation_id, message_id, tool_call_index)', () => {
    expect(idempotencyKeyOf(position)).toBe(
      createHash('sha256').update('["c1","m1",0]').digest('hex'),
    );
  });

  test('the same position gives the same key and id; another position another', () => {
    const key = idempotencyKeyOf(position);
    expect(idempotencyKeyOf({ ...position })).toBe(key);
    expect(toolCallIdOf(tenant, key)).toBe(toolCallIdOf(tenant, key));
    const others = [
      { ...position, index: 1 },
      { ...position, messageId: 'm2' },
      { ...position, conversationId: 'c2' },
      // No two positions share a text: JSON keeps the parts apart.
      { conversationId: 'c1","m1', messageId: '', index: 0 },
    ].map(idempotencyKeyOf);
    expect(new Set([key, ...others]).size).toBe(5);
  });

  test('the id is a UUIDv5 of the tenant, so two tenants never share a call', () => {
    const key = idempotencyKeyOf(position);
    const id = toolCallIdOf(tenant, key);
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(toolCallIdOf('01900000-0000-7000-8000-000000000002', key)).not.toBe(id);
  });

  test('a position that is not a call index is a mistake in the code', () => {
    expect(() => idempotencyKeyOf({ ...position, index: -1 })).toThrow(TypeError);
    expect(() => idempotencyKeyOf({ ...position, index: 0.5 })).toThrow(TypeError);
  });
});

describe('[F3.2] the hash of a call’s tool and arguments', () => {
  test('the order of keys does not matter; the tool and every value do', () => {
    const hash = argsHashOf('items.complete', { item_ids: ['a'], note: 'x' });
    expect(argsHashOf('items.complete', { note: 'x', item_ids: ['a'] })).toBe(hash);
    expect(argsHashOf('items.reopen', { item_ids: ['a'], note: 'x' })).not.toBe(hash);
    expect(argsHashOf('items.complete', { item_ids: ['b'], note: 'x' })).not.toBe(hash);
    expect(argsHashOf('items.complete', { item_ids: ['a'] })).not.toBe(hash);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });
});
