// SPDX-License-Identifier: AGPL-3.0-only
// The accessibility choices of this device for the screens (T0.9-14). `AppThemeProvider` holds them, because text size,
// motion and contrast reach the components through the theme of packages/ui; haptics and earcons are read here by the
// capture screens.
import { browserHaptic, type CaptureHaptic } from '@dawwen/ui/capture';
import { createContext, useContext, useMemo, useState } from 'react';
import { Platform } from 'react-native';
import { type AccessibilityPrefs, readPrefs, writePrefs } from './prefs';

export interface AccessibilitySetting {
  prefs: AccessibilityPrefs;
  /** Kept on this device at once. */
  change: (patch: Partial<AccessibilityPrefs>) => void;
}

export const AccessibilityContext = createContext<AccessibilitySetting | undefined>(undefined);

/** For `AppThemeProvider`: the choices, read from the device before the first paint. */
export function useAccessibilityState(): AccessibilitySetting {
  const [prefs, keep] = useState(readPrefs);
  return useMemo(
    () => ({
      prefs,
      change: (patch) => {
        const next = { ...prefs, ...patch };
        writePrefs(next);
        keep(next);
      },
    }),
    [prefs],
  );
}

export function useAccessibilitySetting(): AccessibilitySetting {
  const setting = useContext(AccessibilityContext);
  if (!setting) throw new Error('useAccessibilitySetting needs an AppThemeProvider above it');
  return setting;
}

const still = () => undefined;
/** Phones have no haptics module yet (T1.1-04 adds it with the capture screen); browsers vibrate where they can. */
const deviceHaptic: (kind: CaptureHaptic) => void = Platform.OS === 'web' ? browserHaptic : still;

/**
 * The `onHaptic` of `RecordButton` (T0.2-09): nothing while the user turned haptics off. Always a function, because
 * `undefined` would give the button its own default.
 */
export function useCaptureHaptic(): (kind: CaptureHaptic) => void {
  return useAccessibilitySetting().prefs.haptics ? deviceHaptic : still;
}
