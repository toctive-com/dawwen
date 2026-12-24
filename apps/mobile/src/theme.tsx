// SPDX-License-Identifier: AGPL-3.0-only
import type { ThemeChoice } from '@dawwen/core';
import { ThemeProvider } from '@dawwen/ui';
import { createContext, type ReactNode, useContext, useMemo, useRef, useState } from 'react';
import { useColorScheme } from 'react-native';
import { applyThemeChoice, readThemeChoice, useMoreContrast } from './device-theme';

interface ThemeSetting {
  choice: ThemeChoice;
  setChoice: (choice: ThemeChoice) => void;
}

/** How the synced `user_settings.theme` reaches this device, and a choice here reaches it (T0.5-07). */
export interface ThemeSync {
  /** A value of the account: shown, and kept for the first paint, but not written back. */
  adopt: (choice: ThemeChoice) => void;
  /** Called with every choice of the user, until it is replaced. `undefined` while nothing syncs. */
  setWriter: (writer: ((choice: ThemeChoice) => void) | undefined) => void;
}

const ThemeSettingContext = createContext<ThemeSetting | undefined>(undefined);
const ThemeSyncContext = createContext<ThemeSync | undefined>(undefined);

/** Light, dark, or whatever the device uses. Components read the colours with `useTheme()` of packages/ui. */
export function AppThemeProvider({ children }: { children: ReactNode }) {
  const [choice, keepChoice] = useState(readThemeChoice);
  const isSystemDark = useColorScheme() === 'dark';
  const hasMoreContrast = useMoreContrast();
  const writer = useRef<(choice: ThemeChoice) => void>(undefined);
  const sync = useMemo<ThemeSync>(
    () => ({
      adopt: (next) => {
        applyThemeChoice(next);
        keepChoice(next);
      },
      setWriter: (next) => {
        writer.current = next;
      },
    }),
    [],
  );
  const setting = useMemo(
    () => ({
      choice,
      setChoice: (next: ThemeChoice) => {
        sync.adopt(next);
        writer.current?.(next);
      },
    }),
    [choice, sync],
  );
  return (
    <ThemeSyncContext value={sync}>
      <ThemeSettingContext value={setting}>
        <ThemeProvider
          choice={choice}
          isSystemDark={isSystemDark}
          hasMoreContrast={hasMoreContrast}
        >
          {children}
        </ThemeProvider>
      </ThemeSettingContext>
    </ThemeSyncContext>
  );
}

export function useThemeSetting(): ThemeSetting {
  const setting = useContext(ThemeSettingContext);
  if (!setting) throw new Error('useThemeSetting needs an AppThemeProvider above it');
  return setting;
}

export function useThemeSync(): ThemeSync {
  const sync = useContext(ThemeSyncContext);
  if (!sync) throw new Error('useThemeSync needs an AppThemeProvider above it');
  return sync;
}
