// SPDX-License-Identifier: AGPL-3.0-only
// Why a change of a setting did not happen, in words: `settings.update` refuses on the device with a `CommandError`
// (`E_NOT_FOUND` while the synced row has not arrived, `E_VALIDATION`…); anything else is the unknown error.
import { CommandError } from '@dawwen/core/errors';
import { errorText, type I18n } from '@dawwen/i18n';

export function refusalText(i18n: Pick<I18n, 't'>, failure: unknown): string {
  return errorText(i18n, failure instanceof CommandError ? failure.code : 'E_UNKNOWN');
}
