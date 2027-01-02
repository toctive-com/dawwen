// SPDX-License-Identifier: AGPL-3.0-only
import { is } from 'drizzle-orm';
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core';
import { expect, test } from 'vitest';
import * as schema from '../schema/index.js';
import { PERSON_REFERENCES } from './person-merge.js';

test('[F4.4-AC3] every table that names a person is re-pointed by a merge', () => {
  const naming = Object.values(schema)
    .filter((value) => is(value, PgTable))
    .map((table) => getTableConfig(table))
    .filter(
      ({ name, foreignKeys, columns }) =>
        // `people` itself: the person that stays takes the last interaction of the others.
        name === 'people' ||
        // No foreign key: the entity depends on `entity_type`.
        name === 'entity_aliases' ||
        foreignKeys.some((key) => getTableConfig(key.reference().foreignTable).name === 'people') ||
        columns.some(({ name: column }) => /^person_ids?$/.test(column)),
    )
    .map(({ name }) => name)
    .sort();
  expect(naming).toEqual(Object.keys(PERSON_REFERENCES).sort());
});
