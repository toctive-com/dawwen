// SPDX-License-Identifier: AGPL-3.0-only
import { expect, expectTypeOf, test } from 'vitest';
import { answerOf, createApiClient, RequestError } from './index.js';

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers });

/** A client of a server that gives one answer, and the request that it got. */
function clientOf(answer: () => Response | Promise<Response>, token?: string) {
  const requests: Request[] = [];
  const api = createApiClient({
    baseUrl: 'https://api.example.com',
    accessToken: () => Promise.resolve(token),
    fetch: async (request) => {
      requests.push(request);
      return answer();
    },
  });
  return { api, requests };
}

const failure = (promise: Promise<unknown>) =>
  promise.then(
    () => expect.unreachable('the request must fail'),
    (error: unknown) => error as RequestError,
  );

test('a request has the token, and its answer the type of the API', async () => {
  const { api, requests } = clientOf(() => json({ status: 'ok' }), 'token-1');
  const answer = await answerOf(api.GET('/healthz'));
  expect(answer).toEqual({ status: 'ok' });
  expectTypeOf(answer).toEqualTypeOf<{ status: 'ok' }>();
  expect(requests[0]?.url).toBe('https://api.example.com/healthz');
  expect(requests[0]?.headers.get('authorization')).toBe('Bearer token-1');
});

test('without a token there is no header', async () => {
  const { api, requests } = clientOf(() => json({ status: 'ok' }));
  await answerOf(api.GET('/healthz'));
  expect(requests[0]?.headers.has('authorization')).toBe(false);
});

test('a refusal becomes an error with its code', async () => {
  const problem = { type: 'about:blank', title: 'Too Many Requests', status: 429 };
  const { api } = clientOf(() =>
    json({ ...problem, code: 'E_RATE_LIMITED', request_id: 'request-1', fields: ['email'] }, 429, {
      'content-type': 'application/problem+json',
      'retry-after': '30',
    }),
  );
  const error = await failure(answerOf(api.GET('/healthz')));
  expect(error).toBeInstanceOf(RequestError);
  expect(error).toMatchObject({
    code: 'E_RATE_LIMITED',
    details: { status: 429, requestId: 'request-1', fields: ['email'], retryAfterSeconds: 30 },
  });
});

test.each([
  ['a code that the app does not know', () => json({ code: 'E_NEW', fields: 7 }, 400), 'E_NEW'],
  [
    'the page of a proxy',
    () => new Response('<h1>Bad gateway</h1>', { status: 502 }),
    'E_UNAVAILABLE',
  ],
  ['no body', () => new Response(null, { status: 404 }), 'E_INTERNAL'],
])('%s is an error too', async (_name, answer, code) => {
  const { api } = clientOf(answer);
  const error = await failure(answerOf(api.GET('/healthz')));
  expect(error).toBeInstanceOf(RequestError);
  expect(error.code).toBe(code);
});

test('offline is E_UNAVAILABLE without a status, and a stopped request stays what it is', async () => {
  const offline = clientOf(() => Promise.reject(new TypeError('fetch failed')));
  const error = await failure(answerOf(offline.api.GET('/healthz')));
  expect(error.code).toBe('E_UNAVAILABLE');
  expect(error.details.status).toBeUndefined();

  const stopped = new DOMException('Stopped', 'AbortError');
  const left = clientOf(() => Promise.reject(stopped));
  await expect(answerOf(left.api.GET('/healthz'))).rejects.toBe(stopped);
});
