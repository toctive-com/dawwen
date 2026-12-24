// SPDX-License-Identifier: AGPL-3.0-only
import { RequestError } from '@dawwen/api-client';
import { errorText, type I18n } from '@dawwen/i18n';
import type { SignedOutReason } from './session';

/** Arabic-Indic and Persian digits, which an Egyptian keyboard may type, as the Western digits that the API reads. */
export function westernDigits(text: string): string {
  return text.replace(/[\u0660-\u0669\u06f0-\u06f9]/g, (digit) =>
    String((digit.codePointAt(0) ?? 0) & 0xf),
  );
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const isEmail = (text: string) => EMAIL.test(text) && text.length <= 254;

/** The text for an error of a sign-in request. `refused` is the text for a refusal of the code or link. */
export function failureText(i18n: Pick<I18n, 't'>, error: unknown, refused: string): string {
  const code = error instanceof RequestError ? error.code : 'E_INTERNAL';
  if (code === 'E_UNAUTHENTICATED') return refused;
  if (code === 'E_INVALID_REQUEST') return i18n.t('sign_in.email_invalid');
  return errorText(i18n, code);
}

/** The user closed the browser's passkey prompt, or it timed out: nothing happened. */
export const isCancelled = (error: unknown) =>
  error instanceof Error && (error.name === 'NotAllowedError' || error.name === 'AbortError');

/** What a refused change has to prove first: the `step_up` of `E_STEP_UP_REQUIRED`. */
export function stepUpOf(
  error: unknown,
): { level: number; methods: readonly string[] } | undefined {
  return error instanceof RequestError && error.code === 'E_STEP_UP_REQUIRED'
    ? (error.details.stepUp ?? { level: 2, methods: [] })
    : undefined;
}

export function reasonText({ t }: Pick<I18n, 't'>, reason: SignedOutReason | undefined) {
  if (reason === 'removed') return t('sign_in.removed');
  if (reason === 'expired' || reason === 'revoked') return t('sign_in.again');
  return undefined;
}
