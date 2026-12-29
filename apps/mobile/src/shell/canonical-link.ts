// SPDX-License-Identifier: AGPL-3.0-only
// The browser half of the link check (src/shell/links): a phone rewrites a link in app/+native-intent.tsx before the
// router reads it, a browser only after, by replacing the address.
import { router, usePathname, useRootNavigationState } from 'expo-router';
import { useEffect } from 'react';
import { Platform } from 'react-native';
import { webRedirectOf } from './links';

export function useCanonicalWebLink(): void {
  const pathname = usePathname();
  const isReady = useRootNavigationState()?.key !== undefined;
  useEffect(() => {
    const location = globalThis.location as Location | undefined;
    if (Platform.OS !== 'web' || !isReady || !location) return;
    const redirect = webRedirectOf(`${location.pathname}${location.search}`);
    if (redirect) router.replace(redirect);
  }, [isReady, pathname]);
}
