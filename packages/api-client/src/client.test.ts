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
  ['an owner revoke', { wipe: true }, true],
  ['a reused refresh token', { wipe: false }, false],
  ['an answer without the flag', {}, false],
  ['a flag that is not a boolean', { wipe: 'true' }, false],
])(
  '[F0.4-AC11] wipe of E_SESSION_REVOKED comes only from the server: %s',
  async (_name, flag, wipe) => {
    const problem = { type: 'about:blank', title: 'Unauthorized', status: 401 };
    const { api } = clientOf(() => json({ ...problem, code: 'E_SESSION_REVOKED', ...flag }, 401));
    const error = await failure(answerOf(api.GET('/healthz')));
    expect(error.details.wipe).toBe(wipe);
  },
);

test('other refusals carry no wipe, and every request can carry headers and cookies', async () => {
  const requests: Request[] = [];
  const api = createApiClient({
    baseUrl: 'https://api.example.com',
    headers: { 'x-dawwen-client': 'web' },
    credentials: 'include',
    fetch: (request) => {
      requests.push(request);
      return Promise.resolve(json({ code: 'E_UNAUTHENTICATED', wipe: true }, 401));
    },
  });
  const error = await failure(answerOf(api.GET('/healthz')));
  expect(error.details).not.toHaveProperty('wipe');
  expect(requests[0]?.headers.get('x-dawwen-client')).toBe('web');
  expect(requests[0]?.credentials).toBe('include');
});

const html = (status: number, headers: Record<string, string> = {}) =>
  new Response('<h1>Sign in to the Wi-Fi</h1>', { status, headers });

test.each([
  ['a code that the app does not know', () => json({ code: 'E_NEW', fields: 7 }, 400), 'E_NEW'],
  ['a proxy without our server behind it', () => html(502), 'E_UNAVAILABLE'],
  ['a proxy that lost the address', () => html(404), 'E_UNAVAILABLE'],
  ['a proxy with a limit', () => html(429), 'E_RATE_LIMITED'],
  ['the sign-in page of a public network', () => html(200), 'E_UNAVAILABLE'],
  ['an empty answer', () => new Response('', { status: 200 }), 'E_UNAVAILABLE'],
])('%s is an error too', async (_name, answer, code) => {
  const { api } = clientOf(answer);
  const error = await failure(answerOf(api.GET('/healthz')));
  expect(error).toBeInstanceOf(RequestError);
  expect(error.code).toBe(code);
});

test('204 is an answer without data', async () => {
  const { api } = clientOf(() => new Response(null, { status: 204 }));
  await expect(answerOf(api.GET('/healthz'))).resolves.toBeUndefined();
});

test('retry-after can be a date, and nonsense is ignored', async () => {
  const wait = async (value: string) => {
    const { api } = clientOf(() => html(503, { 'retry-after': value }));
    return (await failure(answerOf(api.GET('/healthz')))).details.retryAfterSeconds;
  };
  const inAMinute = await wait(new Date(Date.now() + 60_000).toUTCString());
  expect(inAMinute).toBeGreaterThan(55);
  expect(inAMinute).toBeLessThanOrEqual(60);
  expect(await wait('Wed, 21 Oct 2015 07:28:00 GMT')).toBe(0);
  expect(await wait('')).toBeUndefined();
  expect(await wait('soon')).toBeUndefined();
});

// Browsers throw a TypeError, and `expo/fetch` its own FetchError.
test.each([new TypeError('Failed to fetch'), new Error('fetch failed: no network')])(
  'without a connection the code is E_UNAVAILABLE and there is no status: %s',
  async (cause) => {
    const { api } = clientOf(() => Promise.reject(cause));
    const error = await failure(answerOf(api.GET('/healthz')));
    expect(error).toMatchObject({ name: 'RequestError', code: 'E_UNAVAILABLE', cause });
    expect(error.details.status).toBeUndefined();
  },
);

/** Like `expo/fetch`: the error does not say that the request was stopped. */
const stoppable = (request: Request) =>
  new Promise<Response>((_resolve, reject) => {
    const stop = () => {
      reject(new Error('fetch failed: aborted'));
    };
    if (request.signal.aborted) stop();
    request.signal.addEventListener('abort', stop);
  });

test('a request that the app stops is an AbortError, and one that takes too long is not', async () => {
  const api = createApiClient({ baseUrl: 'https://api.example.com', fetch: stoppable });
  const controller = new AbortController();
  const stopped = failure(answerOf(api.GET('/healthz', { signal: controller.signal })));
  controller.abort();
  expect((await stopped).name).toBe('AbortError');

  const late = answerOf(api.GET('/healthz', { signal: AbortSignal.timeout(5) }));
  expect(await failure(late)).toMatchObject({ name: 'RequestError', code: 'E_UNAVAILABLE' });
});

test('a token that cannot be read is not mistaken for being offline', async () => {
  const clientWith = (error: Error) =>
    createApiClient({
      baseUrl: 'https://api.example.com',
      accessToken: () => Promise.reject(error),
      fetch: () => Promise.resolve(json({ status: 'ok' })),
    });
  const locked = await failure(answerOf(clientWith(new Error('locked')).GET('/healthz')));
  expect(locked.code).toBe('E_INTERNAL');
  const revoked = new RequestError('E_SESSION_REVOKED', { status: 401 });
  expect(await failure(answerOf(clientWith(revoked).GET('/healthz')))).toBe(revoked);
});

test('[F0.4-AC13] E_STEP_UP_REQUIRED says what to prove and how', async () => {
  const problem = { type: 'about:blank', title: 'Forbidden', status: 403 };
  const step_up = { level: 2, methods: ['passkey'] };
  const { api } = clientOf(() => json({ ...problem, code: 'E_STEP_UP_REQUIRED', step_up }, 403));
  const error = await failure(answerOf(api.GET('/healthz')));
  expect(error).toMatchObject({ code: 'E_STEP_UP_REQUIRED', details: { stepUp: step_up } });

  const other = clientOf(() => json({ ...problem, code: 'E_FORBIDDEN', step_up }, 403));
  expect((await failure(answerOf(other.api.GET('/healthz')))).details).not.toHaveProperty('stepUp');
});
