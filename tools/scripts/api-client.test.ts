// SPDX-License-Identifier: AGPL-3.0-only
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { renderSchema, update } from './api-client.js';

let directory: string;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'dawwen-api-client-'));
});

afterEach(() => {
  rmSync(directory, { recursive: true });
});

test('a path of the document becomes a type, in a file with our licence', async () => {
  const schema = { type: 'object', properties: { at: { type: 'string' } }, required: ['at'] };
  const responses = {
    200: { description: 'Done', content: { 'application/json': { schema } } },
  };
  const rendered = await renderSchema(
    JSON.stringify({
      openapi: '3.1.0',
      info: { title: 'Test', version: '1' },
      paths: { '/v1/notes': { get: { responses } } },
    }),
  );
  expect(rendered).toMatch(/^\/\/ SPDX-License-Identifier: AGPL-3\.0-only\n/);
  expect(rendered).toContain('"/v1/notes"');
  expect(rendered).toContain('at: string');
});

test('a check names the files that differ and leaves them alone', () => {
  const [same, old, missing] = ['same', 'old', 'missing'].map((name) => join(directory, name)) as [
    string,
    string,
    string,
  ];
  writeFileSync(same, 'new');
  writeFileSync(old, 'old');
  const files = { [same]: 'new', [old]: 'new', [missing]: 'new' };
  expect(update(files, true)).toEqual([old, missing]);
  expect(readFileSync(old, 'utf8')).toBe('old');
  expect(update(files, false)).toEqual([old, missing]);
  expect(update(files, true)).toEqual([]);
});
