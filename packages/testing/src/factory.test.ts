// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from 'vitest';
import { defineFactory, testId } from './factory.js';

interface Workspace {
  tenant_id: string;
  id: string;
  name: string;
}
const defineWorkspace = () =>
  defineFactory<Workspace>((n) => ({ id: testId(n), name: `مطعم ${n}` }));

test('builds numbered rows inside the given tenant', () => {
  const workspace = defineWorkspace();
  const tenant = testId(100);
  expect(workspace(tenant)).toEqual({ tenant_id: tenant, id: testId(1), name: 'مطعم 1' });
  expect(workspace(tenant, { name: 'Toctive' })).toMatchObject({ id: testId(2), name: 'Toctive' });
});

test('a row can never end up in another tenant', () => {
  const workspace = defineWorkspace();
  const sneaky = { tenant_id: testId(2) } as Partial<Workspace>;
  expect(workspace(testId(1), sneaky).tenant_id).toBe(testId(1));
  expect(() => workspace('')).toThrow(TypeError);
});

test('test ids are distinct, valid UUIDv7 values', () => {
  expect(testId(1)).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);
  expect(testId(1)).not.toBe(testId(2));
  expect(() => testId(-1)).toThrow(RangeError);
});
