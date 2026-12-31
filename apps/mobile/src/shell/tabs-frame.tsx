// SPDX-License-Identifier: AGPL-3.0-only
// The frame of app/(tabs) in a browser. Expo Router loads that layout at every start to read its `unstable_settings`,
// also on the way of a signed-out visitor to the sign-in page, the first route of the web app (06-quality §5). So the
// frame, with all the shell behind it, loads once the app knows a session (`preloadTabsFrame`), not with the layout.
// Phones keep it in their one bundle: tabs-frame.native.tsx.
//
// Not React.lazy: React shows the content of a Suspense boundary that waited no sooner than 300 ms after its fallback,
// and Expo Router's own boundaries of the screens below wait again, so every start of a signed-in page got slower.
import { type ComponentType, useEffect, useState } from 'react';

let loaded: ComponentType | undefined;
let loading: Promise<ComponentType> | undefined;

/** Starts loading the frame, once; the signed-in screens call it as soon as the stored session is known. */
export function preloadTabsFrame(): Promise<ComponentType> {
  loading ??= import('./frame').then(({ ShellFrame }) => (loaded = ShellFrame));
  return loading;
}

/** Nothing, on the page's background, for the moment until the frame is there; then the frame. */
export function TabsFrame() {
  const [Frame, setFrame] = useState(() => loaded);
  useEffect(() => {
    if (Frame) return;
    let current = true;
    void preloadTabsFrame().then((frame) => {
      if (current) setFrame(() => frame);
    });
    return () => {
      current = false;
    };
  }, [Frame]);
  return Frame ? <Frame /> : null;
}
