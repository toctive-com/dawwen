// SPDX-License-Identifier: AGPL-3.0-only
import type { ErrorCode } from '@dawwen/core';
import { catalogs } from './catalogs.gen.js';
import type { I18n, MessageKey } from './translate.js';

type KeyOf<Code extends string> = Code extends `E_${infer Name}`
  ? `errors.${Lowercase<Name>}`
  : never;
type ErrorKey = KeyOf<ErrorCode>;

/** The message for the `code` of an error. The text that the server sent is for developers and is never shown. */
export function errorText({ t }: Pick<I18n, 't'>, code: string): string {
  const name = code.replace(/^E_/, '').toLowerCase();
  // Only for its type: a code without a message does not compile.
  const key: MessageKey = `errors.${name}` as ErrorKey;
  // A newer server can send a code that this app does not know.
  return Object.hasOwn(catalogs.en, key) ? t(key) : t('errors.unknown');
}
