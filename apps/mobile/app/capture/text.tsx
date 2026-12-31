// SPDX-License-Identifier: AGPL-3.0-only
// dawwen://capture/text (E1 F1.3, E4 F4.7 route map): opens the quick-capture sheet over the screen the user was on,
// or over Today at a cold start. The link only opens it: nothing is written or saved from a link (02-architecture §9.7).
import { router } from 'expo-router';
import { useEffect } from 'react';
import { openQuickCapture } from '../../src/capture/quick-capture-store';
import { toToday } from '../../src/shell/to-today';

export default function CaptureText() {
  useEffect(() => {
    openQuickCapture();
    if (router.canGoBack()) router.back();
    else toToday();
  }, []);
  return null;
}
