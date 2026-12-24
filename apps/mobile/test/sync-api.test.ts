// SPDX-License-Identifier: AGPL-3.0-only
import { RequestError } from '@dawwen/api-client';
import { createDeviceApi } from '../src/sync/api';
import { channelOf } from '../src/sync/channel';

const requests: Request[] = [];
const answer = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': status >= 400 ? 'application/problem+json' : 'application/json' },
  });

function apiAnswering(...answers: Response[]) {
  requests.length = 0;
  globalThis.fetch = jest.fn((request: Request) => {
    requests.push(request);
    return Promise.resolve(answers.shift() ?? answer(500));
  }) as never;
  const session = {
    accessToken: jest.fn(() => Promise.resolve('access')),
    handleError: jest.fn(() => Promise.resolve()),
  };
  return { api: createDeviceApi('https://api.example.com', session, 'web-7'), session };
}

test('[T0.5-07] sync asks with the access token and the build, and the device tells its language', async () => {
  const token = { token: 't', expires_at: '2026-12-24T10:10:00.000Z' };
  const { api } = apiAnswering(answer(200, token), answer(200, { outcomes: [] }), answer(204));
  await expect(api.token()).resolves.toEqual(token);
  await expect(api.upload({ sent_at: token.expires_at, commands: [] })).resolves.toEqual([]);
  await api.setLocale('en');

  expect(requests.map(({ method, url }) => `${method} ${url}`)).toEqual([
    'GET https://api.example.com/v1/sync/token',
    'POST https://api.example.com/v1/sync/upload',
    'PATCH https://api.example.com/v1/devices/current',
  ]);
  for (const request of requests.slice(0, 2)) {
    expect(request.headers.get('x-dawwen-build')).toBe('web-7');
  }
  expect(
    requests.every((request) => request.headers.get('authorization') === 'Bearer access'),
  ).toBe(true);
  expect(await requests[2]?.json()).toEqual({ locale: 'en' });
});

test('[F0.5-AC12] a refusal reaches the session, which signs out on a revoked one, and the caller', async () => {
  const problem = { type: 'about:blank', title: 'x', status: 426, code: 'E_CLIENT_TOO_OLD' };
  const { api, session } = apiAnswering(answer(426, problem));
  const error = await api.token().catch((caught: unknown) => caught);
  expect(error).toBeInstanceOf(RequestError);
  expect(error).toMatchObject({ code: 'E_CLIENT_TOO_OLD' });
  expect(session.handleError).toHaveBeenCalledWith(error);
});

test('a phone names its system as the channel of its build', () => {
  expect(channelOf()).toBe('ios');
});
