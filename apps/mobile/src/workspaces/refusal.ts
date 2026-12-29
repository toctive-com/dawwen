// SPDX-License-Identifier: AGPL-3.0-only
import { CommandError } from '@dawwen/core';
import { errorText, type I18n } from '@dawwen/i18n';

/**
 * Why a change of the workspace screen did not happen: the code of a refused command, or that no order could be made
 * (a `RangeError` of the sort keys of core, which rebalancing makes very rare), else the unknown error.
 */
export function refusalText(i18n: I18n, error: unknown): string {
  if (error instanceof CommandError) return errorText(i18n, error.code);
  if (error instanceof RangeError) return i18n.t('workspaces.order_failed');
  return errorText(i18n, 'E_UNKNOWN');
}
