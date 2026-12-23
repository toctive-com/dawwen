// SPDX-License-Identifier: AGPL-3.0-only
// In a browser. Phones read the universal link in link-token.native.ts.
import { router, useRootNavigationState } from 'expo-router';
import { useEffect, useState } from 'react';
import { tokenOfUrl } from './link-url';

/** The token after it left the address, for the page that replaced the one that read it. Never stored. */
let kept: string | undefined;

/** Reads the token once and takes it out of the address bar and the history of the browser. */
export function useLinkToken(): string | null {
  const [token] = useState(() => {
    kept = tokenOfUrl(globalThis.location?.href) ?? kept;
    return kept ?? null;
  });
  const isReady = useRootNavigationState()?.key !== undefined;
  useEffect(() => {
    // The router keeps the fragment in its state and writes it back, so only a new address without it removes it.
    if (isReady && globalThis.location?.hash) router.replace('/auth/verify');
  }, [isReady]);
  return token;
}

/** After the link was used, or to ask for a new one. */
export function forgetLinkToken(): void {
  kept = undefined;
}
