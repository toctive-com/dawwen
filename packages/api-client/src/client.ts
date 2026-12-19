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
}

/** Give every request to `answerOf()`: `await answerOf(api.GET('/healthz'))`. */
export type ApiClient = Client<paths>;

export function createApiClient({ baseUrl, accessToken, fetch }: ApiClientOptions): ApiClient {
  const client = createFetchClient<paths>({ baseUrl, ...(fetch ? { fetch } : {}) });
  if (accessToken) {
    client.use({
      onRequest: async ({ request }) => {
        const token = await accessToken();
        if (token !== undefined) request.headers.set('authorization', `Bearer ${token}`);
        return request;
      },
    });
  }
  return client;
}

/** A request that was refused, failed or got no answer. Show `errorText(i18n, error.code)` of packages/i18n. */
export class RequestError extends Error {
  override name = 'RequestError';

  constructor(
    /** A newer server can send a code that this app does not know. `E_UNAVAILABLE` when there was no answer. */
    readonly code: ErrorCode | (string & {}),
    readonly details: {
      /** Absent when there was no answer, for example offline. */
      status?: number;
      requestId?: string;
      fields?: readonly string[];
      retryAfterSeconds?: number;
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
});

interface Result<Data> {
  data?: Data;
  error?: unknown;
  response: Response;
}

/** The data of the answer. Throws `RequestError`, or the reason of the `AbortSignal` that stopped the request. */
export async function answerOf<Data>(request: Promise<Result<Data>>): Promise<Data> {
  let result: Result<Data>;
  try {
    result = await request;
  } catch (error) {
    // `fetch` throws a TypeError when it cannot reach the server.
    if (error instanceof TypeError) throw new RequestError('E_UNAVAILABLE', { cause: error });
    throw error;
  }
  const { data, error, response } = result;
  if (response.ok) return data as Data;

  // A proxy in front of the API answers with its own page.
  const problem = answerSchema.safeParse(error).data;
  const retryAfter = Number(response.headers.get('retry-after') ?? Number.NaN);
  throw new RequestError(
    problem?.code ?? (response.status >= 500 ? 'E_UNAVAILABLE' : 'E_INTERNAL'),
    {
      status: response.status,
      ...(problem?.request_id === undefined ? {} : { requestId: problem.request_id }),
      ...(problem?.fields === undefined ? {} : { fields: problem.fields }),
      ...(Number.isFinite(retryAfter) ? { retryAfterSeconds: retryAfter } : {}),
    },
  );
}
