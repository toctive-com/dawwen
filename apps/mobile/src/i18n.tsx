// SPDX-License-Identifier: AGPL-3.0-only
import { createI18n, createPseudoI18n, type I18n, type Locale, localeOfDevice } from '@dawwen/i18n';
import { getLocales } from 'expo-localization';
import {
  createContext,
  type Dispatch,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useReducer,
} from 'react';
import { keepLocaleChoice, onLocaleChoice, readLocaleChoice } from './device-locale';

interface Language {
  /** What the app speaks now. */
  locale: Locale;
  /** What the user chose last. It differs from `locale` while something holds the language. */
  chosen: Locale;
  holds: number;
}
type Change = { choose: Locale } | { hold: 1 | -1 };

/** The language changes when nothing holds it. */
export function changeLanguage(language: Language, change: Change): Language {
  const chosen = 'choose' in change ? change.choose : language.chosen;
  const holds = language.holds + ('hold' in change ? change.hold : 0);
  return { chosen, holds, locale: holds === 0 ? chosen : language.locale };
}

interface LanguageSetting extends Pick<Language, 'locale' | 'chosen'> {
  setLocale: (locale: Locale) => void;
}

const I18nContext = createContext<I18n | undefined>(undefined);
const LanguageContext = createContext<LanguageSetting | undefined>(undefined);
const HoldContext = createContext<Dispatch<Change> | undefined>(undefined);

const firstLanguage = (): Language => {
  const tags = getLocales().map(({ languageTag }) => languageTag);
  const locale = readLocaleChoice() ?? localeOfDevice(tags);
  return { locale, chosen: locale, holds: 0 };
};

/** The language of the device, until the user chooses one with `useLanguageSetting()`. */
export function I18nProvider({ children }: { children: ReactNode }) {
  const [{ locale, chosen }, change] = useReducer(changeLanguage, undefined, firstLanguage);
  useEffect(() => onLocaleChoice((choose) => change({ choose })), []);
  const i18n = useMemo(() => createAppI18n(locale), [locale]);
  const setting = useMemo(
    () => ({
      locale,
      chosen,
      setLocale: (next: Locale) => {
        keepLocaleChoice(next);
        change({ choose: next });
      },
    }),
    [locale, chosen],
  );
  return (
    <HoldContext value={change}>
      <LanguageContext value={setting}>
        <I18nContext value={i18n}>{children}</I18nContext>
      </LanguageContext>
    </HoldContext>
  );
}

function createAppI18n(locale: Locale): I18n {
  if (!__DEV__) return createI18n({ locale });
  const onProblem = (key: string, reason: string) => console.warn(`Message ${key} is ${reason}`);
  // Expo puts the value here when it builds the bundle, but only for this exact notation.
  const pseudo: unknown = process.env.EXPO_PUBLIC_PSEUDO_LOCALE;
  if (pseudo === 'en-XA' || pseudo === 'ar-XB') return createPseudoI18n(pseudo, onProblem);
  return createI18n({ locale, onProblem });
}

export function useI18n(): I18n {
  const i18n = useContext(I18nContext);
  if (!i18n) throw new Error('useI18n needs an I18nProvider above it');
  return i18n;
}

/** For the settings. Say `app.language_later` while `chosen` is not yet `locale`. */
export function useLanguageSetting(): LanguageSetting {
  const setting = useContext(LanguageContext);
  if (!setting) throw new Error('useLanguageSetting needs an I18nProvider above it');
  return setting;
}

/** While `isActive`, for example during a recording, a new language waits: the page must not turn around under a finger. */
export function useHoldLanguage(isActive: boolean): void {
  const change = useContext(HoldContext);
  if (!change) throw new Error('useHoldLanguage needs an I18nProvider above it');
  useEffect(() => {
    if (!isActive) return undefined;
    change({ hold: 1 });
    return () => {
      change({ hold: -1 });
    };
  }, [change, isActive]);
}
