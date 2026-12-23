// SPDX-License-Identifier: AGPL-3.0-only
// The helpers of the cross-tenant harness: a detector that finds nothing would let every route pass.
import { testId } from '@dawwen/testing';
import { expect, test } from 'vitest';
import { leaksIn, type Route, urlOf, variantsOf, type World } from './fuzz.js';

const session = (device: string) => ({
  access_token: 'a',
  refresh_token: 'r',
  expires_in: 600,
  device_id: device,
  user_id: testId(1),
  tenant_id: testId(2),
});

const world: World = {
  victim: {
    tenant: testId(10),
    user: testId(11),
    email: 'victim@example.com',
    session: session(testId(12)),
  },
  attacker: {
    tenant: testId(20),
    user: testId(21),
    email: 'attacker@example.com',
    session: session(testId(22)),
  },
  victimIds: [testId(13), testId(14)],
  signInCode: () => Promise.resolve({ code: '000000', nonce: 'n' }),
};

test('every UUID of a request is replaced by each id of the victim, one at a time', () => {
  const request = { payload: { a: testId(99), list: [{ b: testId(98) }], text: 'not-an-id' } };
  const variants = variantsOf(request, world);
  // The attack, 2 slots × 4 victim ids (tenant, user and 2 rows), and the added tenant fields.
  expect(variants).toHaveLength(1 + 2 * 4 + 1);
  expect(variants[0]).toBe(request);
  expect(variants).toContainEqual({ payload: { ...request.payload, a: testId(13) } });
  expect(variants).toContainEqual({
    payload: { ...request.payload, list: [{ b: world.victim.tenant }] },
  });
  expect(variants.at(-1)?.payload).toMatchObject({
    tenant_id: world.victim.tenant,
    user_id: world.victim.user,
    device_id: testId(12),
  });
  expect(request.payload.a).toBe(testId(99));
});

test('an answer leaks what of the victim it shows, unless the request sent it', () => {
  expect(leaksIn(`{"id":"${testId(13)}"}`, {}, world)).toEqual([testId(13)]);
  expect(leaksIn(`{"id":"${testId(13).toUpperCase()}"}`, {}, world)).toEqual([testId(13)]);
  expect(leaksIn('{"to":"VICTIM@example.com"}', {}, world)).toEqual(['victim@example.com']);
  expect(leaksIn(`{"id":"${testId(13)}"}`, { payload: { id: testId(13) } }, world)).toEqual([]);
  expect(leaksIn(`{"id":"${testId(22)}"}`, {}, world)).toEqual([]);
});

test('path parameters take the given id, or a foreign one', () => {
  const route: Route = {
    key: 'GET /v1/items/:id',
    method: 'GET',
    path: '/v1/items/:id',
    session: true,
    probe: false,
    stepUp: undefined,
  };
  expect(urlOf(route, { params: { id: testId(13) }, query: { q: 'x' } }, world)).toBe(
    `/v1/items/${testId(13)}?q=x`,
  );
  expect(urlOf(route, {}, world)).toBe(`/v1/items/${world.victim.tenant}`);
});
