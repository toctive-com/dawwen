// SPDX-License-Identifier: AGPL-3.0-only
import { createI18n, type I18n, localeOfDevice } from '@dawwen/i18n';
import { getLocales } from 'expo-localization';
import { createContext, type ReactNode, useContext, useState } from 'react';

const I18nContext = createContext<I18n | undefined>(undefined);

/** Uses the device's language until the user's own setting is synced (T0.3-04). */
export function I18nProvider({ children }: { children: ReactNode }) {
  const [i18n] = useState(() =>
    createI18n({
      locale: localeOfDevice(getLocales().map(({ languageTag }) => languageTag)),
      ...(__DEV__ && {
        onProblem: (key: string, reason: string) => console.warn(`Message ${key} is ${reason}`),
      }),
    }),
  );
  return <I18nContext value={i18n}>{children}</I18nContext>;
}

export function useI18n(): I18n {
  const i18n = useContext(I18nContext);
  if (!i18n) throw new Error('useI18n needs an I18nProvider above it');
  return i18n;
}
