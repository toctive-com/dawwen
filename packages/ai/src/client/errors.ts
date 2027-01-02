// SPDX-License-Identifier: AGPL-3.0-only
// Why a call to a model failed. Messages never quote the request, the answer or the provider.
import { z } from 'zod';

export type AiErrorCode =
  /** The caller stopped it. */
  | 'E_AI_CANCELLED'
  | 'E_AI_TIMEOUT'
  | 'E_AI_NETWORK'
  /** The key is missing or wrong. */
  | 'E_AI_AUTH'
  /** The credit or the limit of the key is used up. */
  | 'E_AI_NO_CREDIT'
  | 'E_AI_RATE_LIMITED'
  /** No provider of the models fits the price, the privacy or the parameters, or a rule of the account forbids them. */
  | 'E_AI_NO_PROVIDER'
  /**
   * The request carries other people's content (or the tenant wants strict privacy) and no model or adapter of this run
   * keeps nothing. Nothing was sent (D-027, 03-ai §7.5). Every refusal for privacy uses it, chat, transcription, speech
   * and direct adapters alike. Not final: a stage moves on to its next adapter, and only when every adapter refuses
   * (`acrossAdapters`) does the capture end `E_NO_ZDR_PROVIDER`.
   */
  | 'E_AI_NO_ZDR'
  | 'E_AI_UNAVAILABLE'
  | 'E_AI_TOO_LONG'
  /** The model or a filter declined. */
  | 'E_AI_REFUSED'
  | 'E_AI_BAD_REQUEST'
  /** The answer reached the limit of tokens before its end. */
  | 'E_AI_CUT_OFF'
  /** The answer does not have the form that was asked for, also after a second try. */
  | 'E_AI_BAD_ANSWER';

export class AiError extends Error {
  override name = 'AiError';

  constructor(
    readonly code: AiErrorCode,
    detail: string,
    options: ErrorOptions & { retryAfterMs?: number | undefined } = {},
  ) {
    super(`${code}: ${detail}`, options);
    this.retryAfterMs = options.retryAfterMs;
  }

  /** How long the provider asks to wait. */
  readonly retryAfterMs: number | undefined;
}

/** After these, another model would fail in the same way. */
export const FINAL_CODES: ReadonlySet<AiErrorCode> = new Set<AiErrorCode>([
  'E_AI_CANCELLED',
  'E_AI_AUTH',
  'E_AI_NO_CREDIT',
]);
export const isFinal = ({ code }: AiError) => FINAL_CODES.has(code);

export const apiErrorSchema = z.object({
  code: z.union([z.number(), z.string()]).nullish().catch(null),
  metadata: z
    .object({
      error_type: z.string().nullish(),
      limit_source: z.string().nullish(),
      /** Why a filter stopped the request. It comes without a type. */
      reasons: z.array(z.unknown()).nullish(),
    })
    .nullish()
    .catch(null),
});
export type ApiError = z.infer<typeof apiErrorSchema>;

const BY_TYPE: Record<string, AiErrorCode> = {
  context_length_exceeded: 'E_AI_TOO_LONG',
  string_too_long: 'E_AI_TOO_LONG',
  payload_too_large: 'E_AI_TOO_LONG',
  max_tokens_exceeded: 'E_AI_CUT_OFF',
  token_limit_exceeded: 'E_AI_NO_CREDIT',
  payment_required: 'E_AI_NO_CREDIT',
  authentication: 'E_AI_AUTH',
  permission_denied: 'E_AI_NO_PROVIDER',
  rate_limit_exceeded: 'E_AI_RATE_LIMITED',
  not_found: 'E_AI_NO_PROVIDER',
  content_policy_violation: 'E_AI_REFUSED',
  refusal: 'E_AI_REFUSED',
  timeout: 'E_AI_TIMEOUT',
};

const BY_STATUS: Record<number, AiErrorCode> = {
  401: 'E_AI_AUTH',
  402: 'E_AI_NO_CREDIT',
  403: 'E_AI_NO_PROVIDER',
  404: 'E_AI_NO_PROVIDER',
  408: 'E_AI_TIMEOUT',
  413: 'E_AI_TOO_LONG',
  429: 'E_AI_RATE_LIMITED',
  504: 'E_AI_TIMEOUT',
};

/** An error of OpenRouter: with its HTTP status, or inside an answer that began well. */
export function fromApi(
  error: ApiError | undefined,
  status: number,
  retryAfter: string | null = null,
): AiError {
  const { error_type, reasons } = error?.metadata ?? {};
  const type = error_type ?? (reasons ? 'content_policy_violation' : '');
  const limit = error?.metadata?.limit_source;
  const seconds = Number(retryAfter ?? Number.NaN);
  const detail = `OpenRouter answered ${status}${/^\w{1,64}$/.test(type) ? ` (${type})` : ''}`;
  return new AiError(codeOf(type, limit, status), detail, {
    retryAfterMs: seconds >= 0 ? seconds * 1000 : undefined,
  });
}

function codeOf(type: string, limit: string | null | undefined, status: number): AiErrorCode {
  // Too many calls at once. It passes when they end.
  if (limit === 'openrouter_in_flight_budget') return 'E_AI_RATE_LIMITED';
  // Also comes with the status 403, like a key that may not do something.
  if (limit) return 'E_AI_NO_CREDIT';
  return (
    BY_TYPE[type] ??
    BY_STATUS[status] ??
    (status >= 400 && status < 500 ? 'E_AI_BAD_REQUEST' : 'E_AI_UNAVAILABLE')
  );
}
