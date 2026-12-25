// SPDX-License-Identifier: AGPL-3.0-only
// The browser's twins of modules for phones: the check of the database is for phones only (database-check.native
// .test.ts), and a browser has its own Web Crypto (web-crypto.test.ts has the phone's).
import { checkDatabase, runRequestedCheck } from '../src/sync/check.ts';
import { lostEditsOf, markLostEdits } from '../src/sync/lost-edits.ts';
import '../src/web-crypto.ts';

test('a browser has no check of the phone database', async () => {
  await expect(checkDatabase()).rejects.toThrow('Only phones have this check');
});

test('a browser ignores a request for the check', () => {
  expect(runRequestedCheck()).toBeUndefined();
});

test('a browser never loses the key of its database, so it has nothing to tell', () => {
  markLostEdits('u', new Date());
  expect(lostEditsOf('u')).toBeUndefined();
});

test('a browser keeps its own Web Crypto', () => {
  expect(globalThis.crypto.getRandomValues(new Uint8Array(4))).toHaveLength(4);
});
