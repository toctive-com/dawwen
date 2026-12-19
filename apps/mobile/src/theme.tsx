// SPDX-License-Identifier: AGPL-3.0-only
import type { ThemeChoice } from '@dawwen/core';
import { ThemeProvider } from '@dawwen/ui';
import { createContext, type ReactNode, useContext, useMemo, useState } from 'react';
import { useColorScheme } from 'react-native';
import { applyThemeChoice, readThemeChoice, useMoreContrast } from './device-theme';

interface ThemeSetting {
  choice: ThemeChoice;
  setChoice: (choice: ThemeChoice) => void;
}

const ThemeSettingContext = createContext<ThemeSetting | undefined>(undefined);

/** Light, dark, or whatever the device uses. Components read the colours with `useTheme()` of packages/ui. */
export function AppThemeProvider({ children }: { children: ReactNode }) {
  const [choice, keepChoice] = useState(readThemeChoice);
  const isSystemDark = useColorScheme() === 'dark';
  const hasMoreContrast = useMoreContrast();
  const setting = useMemo(
    () => ({
      choice,
      setChoice: (next: ThemeChoice) => {
        applyThemeChoice(next);
        keepChoice(next);
      },
    }),
    [choice],
  );
  return (
    <ThemeSettingContext value={setting}>
      <ThemeProvider choice={choice} isSystemDark={isSystemDark} hasMoreContrast={hasMoreContrast}>
        {children}
      </ThemeProvider>
    </ThemeSettingContext>
  );
}

export function useThemeSetting(): ThemeSetting {
  const setting = useContext(ThemeSettingContext);
  if (!setting) throw new Error('useThemeSetting needs an AppThemeProvider above it');
  return setting;
}
