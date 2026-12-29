// SPDX-License-Identifier: AGPL-3.0-only
// What every request to OpenRouter shares, chat or transcription: its time (03-ai §2.1 rule 1), the one quick retry
// (rule 2) and the reading of a failure.
import type { ResolvedTask } from '../registry/resolve.js';
import { AiError, type AiErrorCode } from './errors.js';

/** Errors that may not happen again a moment later (03-ai §2.1 rule 2, §8.6). */
export const TRANSIENT = new Set<AiErrorCode>(['E_AI_TIMEOUT', 'E_AI_NETWORK', 'E_AI_UNAVAILABLE']);
export const MAX_JITTER_MS = 300;
/** Less than this before the deadline: no model answers in time, so the request gets the full timeout. */
const MIN_CALL_MS = 1000;

export interface Deadline {
  /** Milliseconds since 1970. */
  at: number;
  /** The time the stages after this one need. */
  reserveMs?: number | undefined;
}

/** The time a request gets: the timeout of its task, or what is left before the deadline (03-ai §2.1 rule 1). */
export function timeoutOf(
  task: Pick<ResolvedTask, 'timeoutMs'>,
  deadline: Deadline | undefined,
  now: number,
): number {
  if (!deadline) return task.timeoutMs;
  const left = deadline.at - now - (deadline.reserveMs ?? 0);
  return left >= MIN_CALL_MS ? Math.min(task.timeoutMs, left) : task.timeoutMs;
}

/** Waits, or less when the caller stops. */
export const pause = (ms: number, signal: AbortSignal | undefined) =>
  new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    };
    const timer = globalThis.setTimeout(done, ms);
    signal?.addEventListener('abort', done, { once: true });
  });

/** Other people's content, or a tenant that wants it for everything: only providers that keep nothing (03-ai §7.5). */
export const isPrivate = ({
  thirdParty,
  strictPrivacy = false,
}: {
  thirdParty: boolean;
  strictPrivacy?: boolean | undefined;
}) => thirdParty || strictPrivacy;

export const cancelled = () => new AiError('E_AI_CANCELLED', 'the caller stopped it');

export function toAiError(
  error: unknown,
  caller: AbortSignal | undefined,
  late: AbortSignal,
): AiError {
  if (error instanceof AiError) return error;
  if (caller?.aborted) return cancelled();
  if (late.aborted) return new AiError('E_AI_TIMEOUT', 'no answer in time');
  return new AiError('E_AI_NETWORK', 'the connection failed', { cause: error });
}
