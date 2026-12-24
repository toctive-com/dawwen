// SPDX-License-Identifier: AGPL-3.0-only
import type { ErrorCode } from '@dawwen/core';
import createFetchClient, { type Client } from 'openapi-fetch';
import { z } from 'zod';
import type { paths } from './schema.gen.js';

export interface ApiClientOptions {
  /** Without `/v1`, which is part of the paths. */
  baseUrl: string;
  /** Read before each request, because the token lives for 10 minutes. */
  accessToken?: () => Promise<string | undefined>;
  /** `expo/fetch` on phones. */
  fetch?: (request: Request) => Promise<Response>;
  /** Sent with every request, such as `X-Dawwen-Client: web`. */
  headers?: Record<string, string>;
  /** `include` for the web app, whose refresh token is a cookie of the API (02-architecture §4.2). */
  credentials?: RequestCredentials;
}

/** Give every request to `answerOf()`: `await answerOf(api.GET('/healthz'))`. */
export type ApiClient = Client<paths>;

export function createApiClient({
  baseUrl,
  accessToken,
  fetch,
  headers,
  credentials,
}: ApiClientOptions): ApiClient {
  const client = createFetchClient<paths>({
    baseUrl,
    ...(fetch ? { fetch } : {}),
    ...(headers ? { headers } : {}),
    ...(credentials ? { credentials } : {}),
  });
  client.use({
    onRequest: async ({ request }) => {
      const token = await accessToken?.().catch((error: unknown) => {
        // Not "offline": reading or refreshing the token failed.
        throw error instanceof RequestError
          ? error
          : new RequestError('E_INTERNAL', { cause: error });
      });
      if (token !== undefined) request.headers.set('authorization', `Bearer ${token}`);
      return request;
    },
    onError: ({ request, error }) => {
      const reason: unknown = request.signal.aborted ? request.signal.reason : undefined;
      // `fetch` of browsers and of Expo report this differently.
      const stopped = request.signal.aborted && nameOf(reason) !== 'TimeoutError';
      return stopped
        ? Object.assign(new Error('The request was stopped', { cause: reason }), {
            name: 'AbortError',
          })
        : new RequestError('E_UNAVAILABLE', { cause: error });
    },
  });
  return client;
}

/** A request that was refused, failed or got no answer. Show `errorText(i18n, error.code)` of packages/i18n. */
export class RequestError extends Error {
  override name = 'RequestError';

  constructor(
    /** A newer server can send a code that this app does not know. `E_UNAVAILABLE` when the API did not answer. */
    readonly code: ErrorCode | (string & {}),
    readonly details: {
      /** Absent when there was no answer, for example offline. */
      status?: number;
      requestId?: string;
      fields?: readonly string[];
      retryAfterSeconds?: number;
      /**
       * Only with `E_SESSION_REVOKED`, and only from the server: `true` when the owner revoked this device, so the app
       * deletes its local data; otherwise the app only signs in again and keeps everything (F0.4).
       */
      wipe?: boolean;
      /** Only with `E_STEP_UP_REQUIRED`: the level to prove and the ways this device can, most preferred first. */
      stepUp?: { level: number; methods: readonly string[] };
      cause?: unknown;
    } = {},
  ) {
    super(code, { cause: details.cause });
  }
}

/** Less strict than `problemSchema` of packages/core, because the server can be newer than the app. */
const answerSchema = z.object({
  code: z.string(),
  request_id: z.string().optional().catch(undefined),
  fields: z.array(z.string()).optional().catch(undefined),
  wipe: z.boolean().optional().catch(undefined),
  step_up: z
    .object({ level: z.number(), methods: z.array(z.string()) })
    .optional()
    .catch(undefined),
});

/** Only for answers that the API did not write: those of a proxy, or of the sign-in page of a public network. */
const CODE_OF_STATUS: Partial<Record<number, ErrorCode>> = {
  413: 'E_TOO_LARGE',
  429: 'E_RATE_LIMITED',
};

const nameOf = (error: unknown) => (error instanceof Error ? error.name : undefined);

/** The header has seconds or a date. */
function secondsUntil(retryAfter: string | null): number | undefined {
  if (!retryAfter) return undefined;
  const seconds = /^\d+$/.test(retryAfter)
    ? Number(retryAfter)
    : Math.ceil((Date.parse(retryAfter) - Date.now()) / 1000);
  return Number.isFinite(seconds) ? Math.max(0, seconds) : undefined;
}

interface Result<Data> {
  data?: Data;
  error?: unknown;
  response: Response;
}

/**
 * The data of the answer. Throws `RequestError`, or an error with the name `AbortError` when the request was stopped with
 * its signal. A request that ran out of time got no answer, so it is `E_UNAVAILABLE`.
 */
export async function answerOf<Data>(request: Promise<Result<Data>>): Promise<Data> {
  let result: Result<Data>;
  try {
    result = await request;
  } catch (error) {
    if (error instanceof RequestError || nameOf(error) === 'AbortError') throw error;
    // The connection broke in the middle of the answer, or the answer is not JSON.
    throw new RequestError('E_UNAVAILABLE', { cause: error });
  }
  const { data, error, response } = result;
  // The API answers 204 when there is nothing to say; any other empty answer is not from it.
  if (response.ok && (data !== undefined || response.status === 204)) return data as Data;

  const problem = answerSchema.safeParse(error).data;
  const retryAfterSeconds = secondsUntil(response.headers.get('retry-after'));
  throw new RequestError(problem?.code ?? CODE_OF_STATUS[response.status] ?? 'E_UNAVAILABLE', {
    status: response.status,
    ...(problem?.request_id === undefined ? {} : { requestId: problem.request_id }),
    ...(problem?.fields === undefined ? {} : { fields: problem.fields }),
    // Anything but a real `true` keeps the data: a wipe that never happens can be repeated, a wrong one cannot be undone.
    ...(problem?.code === 'E_SESSION_REVOKED' ? { wipe: problem.wipe === true } : {}),
    ...(problem?.code === 'E_STEP_UP_REQUIRED' && problem.step_up
      ? { stepUp: problem.step_up }
      : {}),
    ...(retryAfterSeconds === undefined ? {} : { retryAfterSeconds }),
  });
}
