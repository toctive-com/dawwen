// SPDX-License-Identifier: AGPL-3.0-only
// The frame of app/(tabs) in a browser. Expo Router loads that layout at every start to read its `unstable_settings`,
// also on the way of a signed-out visitor to the sign-in page, the first route of the web app (06-quality §5). So the
// frame, with all the shell behind it, loads when a signed-in user's tabs first show, not with the layout. Phones keep
// it in their one bundle: tabs-frame.native.tsx.
import { lazy, Suspense } from 'react';

const Frame = lazy(async () => ({ default: (await import('./frame')).ShellFrame }));

export function TabsFrame() {
  return (
    <Suspense fallback={null}>
      <Frame />
    </Suspense>
  );
}
