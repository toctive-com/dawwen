// SPDX-License-Identifier: AGPL-3.0-only
import { useLinkingURL } from 'expo-linking';
import { tokenOfUrl } from './link-url';

/** The token of the universal link that opened this page; `null` without one. */
export function useLinkToken(): string | null {
  return tokenOfUrl(useLinkingURL()) ?? null;
}

/** The universal link stays with the system; nothing is kept here. */
export function forgetLinkToken(): void {}
