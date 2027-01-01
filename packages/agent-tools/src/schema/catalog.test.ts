// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from 'vitest';
import { catalogOf, TOOL_SCHEMAS } from './catalog.js';

describe('[F3.2] tool catalog', () => {
  test('looks up entries by name, in the order given', () => {
    const catalog = catalogOf([{ name: 'items.list' }, { name: 'search' }]);
    expect(catalog.names).toEqual(['items.list', 'search']);
    expect(catalog.get('search')).toEqual({ name: 'search' });
    expect(catalog.has('items.list')).toBe(true);
    expect(catalog.has('items.get')).toBe(false);
    expect(catalog.get('items.get')).toBeUndefined();
  });

  test('refuses two entries with one name', () => {
    expect(() =>
      catalogOf([{ name: 'search' }, { name: 'items.list' }, { name: 'search' }]),
    ).toThrow('Tool search is defined twice');
  });

  test('is frozen, so no caller can add a tool at run time', () => {
    const catalog = catalogOf([{ name: 'search' }]);
    expect(Object.isFrozen(catalog)).toBe(true);
    expect(Object.isFrozen(catalog.all)).toBe(true);
    expect(Object.isFrozen(catalog.names)).toBe(true);
  });

  test('the product catalog has unique names', () => {
    expect(new Set(TOOL_SCHEMAS.names).size).toBe(TOOL_SCHEMAS.all.length);
  });
});
