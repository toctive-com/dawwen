// SPDX-License-Identifier: AGPL-3.0-only
import { STATUS_CODES } from 'node:http';
import { CommandError, type ErrorCode, type Problem } from '@dawwen/core';
import type { Logger } from '@dawwen/observability';
import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException } from '@nestjs/common';
import { ZodValidationException } from 'nestjs-zod';
import { z } from 'zod';
import { ApiError, type StepUpNeed } from './api-error.js';

/** The part of Fastify's reply that is used here. */
interface Reply {
  raw: { headersSent: boolean; destroy: () => void };
  getHeader: (name: string) => unknown;
  header: (name: string, value: string | number) => Reply;
  statusCode: number;
  type: (contentType: string) => Reply;
  send: (body: Problem) => unknown;
}

const STATUS: Record<ErrorCode, number> = {
  E_UNKNOWN_COMMAND: 400,
  E_INVALID_ARGS: 400,
  E_INVALID_REQUEST: 400,
  E_UNAUTHENTICATED: 401,
  E_SESSION_REVOKED: 401,
  E_NOT_CLIENT_CALLABLE: 403,
  E_SERVER_OWNED: 403,
  E_STEP_UP_REQUIRED: 403,
  E_DEVICE_RESTRICTED: 403,
  E_FORBIDDEN: 403,
  E_TENANT_MISMATCH: 403,
  E_MODEL_CAPABILITY: 422,
  E_MODEL_UNAVAILABLE: 422,
  E_MODEL_UNEVALUATED: 409,
  E_BUDGET_CAPPED: 409,
  E_NOT_FOUND: 404,
  E_ALREADY_EXISTS: 409,
  E_CONFLICT_NATURAL_KEY: 409,
  E_WORKSPACE_PERSONAL_LOCKED: 409,
  E_STATUS_TRANSITION: 409,
  E_ITEM_PARENT: 409,
  E_REMINDER_NO_DUE: 409,
  E_RECURRENCE: 409,
  E_PERSON_MERGED: 409,
  E_DEPENDENCY_REJECTED: 409,
  E_TOO_LARGE: 413,
  E_CLIENT_TOO_OLD: 426,
  E_RATE_LIMITED: 429,
  E_INTERNAL: 500,
  E_UNAVAILABLE: 503,
};

/** For refusals of Nest and Fastify, such as an unknown address or a body that is not JSON. */
const CODE_OF_STATUS: Partial<Record<number, ErrorCode>> = {
  401: 'E_UNAUTHENTICATED',
  403: 'E_FORBIDDEN',
  404: 'E_NOT_FOUND',
  413: 'E_TOO_LARGE',
  429: 'E_RATE_LIMITED',
  502: 'E_UNAVAILABLE',
  503: 'E_UNAVAILABLE',
  504: 'E_UNAVAILABLE',
};

interface Refusal {
  code: ErrorCode;
  /** Differs from the status of the code for some refusals of Nest and Fastify, such as 415. */
  status: number;
  fields?: readonly string[];
  retryAfterSeconds?: number;
  wipe?: boolean;
  stepUp?: StepUpNeed;
}

function refusalOf(error: unknown): Refusal {
  if (error instanceof ApiError) {
    return { code: error.code, status: STATUS[error.code], ...error.options };
  }
  if (error instanceof CommandError) {
    return { code: error.code, status: STATUS[error.code], fields: error.fields };
  }
  if (error instanceof ZodValidationException) {
    return { code: 'E_INVALID_REQUEST', status: 400, fields: invalidFields(error.getZodError()) };
  }
  const status = statusOf(error);
  if (status < 400 || status > 599) return { code: 'E_INTERNAL', status: 500 };
  return {
    code: CODE_OF_STATUS[status] ?? (status < 500 ? 'E_INVALID_REQUEST' : 'E_INTERNAL'),
    status,
  };
}

/** Fastify marks its own errors with `statusCode`. */
function statusOf(error: unknown): number {
  if (error instanceof HttpException) return error.getStatus();
  const { statusCode, code } = (error ?? {}) as { statusCode?: unknown; code?: unknown };
  const isFastify = typeof code === 'string' && code.startsWith('FST_');
  return isFastify && typeof statusCode === 'number' ? statusCode : 500;
}

const NAME = /^\w+$/;

/**
 * Where the request is wrong. Not the messages of zod, which can contain values. A key that is not a name, such as one that
 * a user chose for an entry of a record, becomes `*`.
 */
function invalidFields(error: unknown): string[] {
  if (!(error instanceof z.ZodError)) return [];
  return [
    ...new Set(
      error.issues
        .map(({ path }) => path.map((part) => (NAME.test(String(part)) ? part : '*')).join('.'))
        .filter(Boolean),
    ),
  ];
}

function send(
  reply: Reply,
  { code, status, fields = [], retryAfterSeconds, wipe, stepUp }: Refusal,
): void {
  const requestId = reply.getHeader('x-request-id');
  const problem: Problem = {
    type: 'about:blank',
    title: STATUS_CODES[status] ?? 'Error',
    status,
    code,
    ...(typeof requestId === 'string' ? { request_id: requestId } : {}),
    ...(fields.length > 0 ? { fields: [...fields] } : {}),
    ...(code === 'E_SESSION_REVOKED' ? { wipe: wipe ?? false } : {}),
    ...(code === 'E_STEP_UP_REQUIRED' && stepUp ? { step_up: stepUp } : {}),
  };
  if (retryAfterSeconds !== undefined) reply.header('retry-after', Math.ceil(retryAfterSeconds));
  reply.statusCode = status;
  reply.header('cache-control', 'no-store').type('application/problem+json').send(problem);
}

/**
 * For Fastify's option `frameworkErrors`: an address that cannot be decoded is refused before hooks and filters run.
 * Fastify's own answer repeats the address.
 */
export function refuseBadAddress(_error: unknown, _request: unknown, reply: unknown): void {
  // The type of Fastify's reply depends on the route, and there is no route here.
  send(reply as Reply, { code: 'E_INVALID_REQUEST', status: 400 });
}

/** Answers every error of a request in one format, `Problem` of packages/core. */
@Catch()
export class ProblemFilter implements ExceptionFilter {
  constructor(private readonly log?: Logger) {}

  catch(error: unknown, host: ArgumentsHost): void {
    const reply = host.switchToHttp().getResponse<Reply>();
    const refusal = refusalOf(error);
    if (refusal.status >= 500) this.log?.error('Unexpected error', { code: refusal.code, error });
    // A stream has started: its status cannot change any more. Cutting it tells the client that it is not complete.
    if (reply.raw.headersSent) {
      reply.raw.destroy();
      return;
    }
    send(reply, refusal);
  }
}
