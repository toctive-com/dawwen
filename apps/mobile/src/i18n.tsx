// SPDX-License-Identifier: AGPL-3.0-only
import {
  createI18n,
  createPseudoI18n,
  type I18n,
  type I18nOptions,
  type Locale,
  localeOfDevice,
} from '@dawwen/i18n';
import { getLocales } from 'expo-localization';
import {
  createContext,
  type Dispatch,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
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

/**
 * How the account reads its texts besides the language: the digits (`user_settings.numerals`, D-062) and the gender
 * Arabic addresses it with (`user_settings.address_gender`, D-101). Western digits and neutral wording until the
 * settings arrive, and again after sign-out.
 */
export type Reader = Required<Pick<I18nOptions, 'numerals'>> & Pick<I18nOptions, 'gender'>;

export const DEFAULT_READER: Reader = { numerals: 'latn', gender: undefined };

/** How the synced `user_settings.locale` reaches this device, and a choice here reaches it (T0.5-07). */
export interface LanguageSync {
  /** A value of the account: spoken (once nothing holds the language), kept for the first paint, not written back. */
  adopt: (locale: Locale) => void;
  /** The digits and the gender of the account (F0.9 Language & region, T0.9-02). */
  adoptReader: (reader: Reader) => void;
  /** Called with every choice of the user, until it is replaced. `undefined` while nothing syncs. */
  setWriter: (writer: ((locale: Locale) => void) | undefined) => void;
}

const I18nContext = createContext<I18n | undefined>(undefined);
const LanguageSyncContext = createContext<LanguageSync | undefined>(undefined);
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
  const [reader, setReader] = useState(DEFAULT_READER);
  const { numerals, gender } = reader;
  const i18n = useMemo(
    () => createAppI18n({ locale, numerals, gender }),
    [locale, numerals, gender],
  );
  const writer = useRef<(locale: Locale) => void>(undefined);
  const sync = useMemo<LanguageSync>(
    () => ({
      adopt: (next) => {
        keepLocaleChoice(next);
        change({ choose: next });
      },
      adoptReader: (next) => {
        setReader((current) =>
          current.numerals === next.numerals && current.gender === next.gender ? current : next,
        );
      },
      setWriter: (next) => {
        writer.current = next;
      },
    }),
    [],
  );
  const setting = useMemo(
    () => ({
      locale,
      chosen,
      setLocale: (next: Locale) => {
        sync.adopt(next);
        writer.current?.(next);
      },
    }),
    [locale, chosen, sync],
  );
  return (
    <HoldContext value={change}>
      <LanguageSyncContext value={sync}>
        <LanguageContext value={setting}>
          <I18nContext value={i18n}>{children}</I18nContext>
        </LanguageContext>
      </LanguageSyncContext>
    </HoldContext>
  );
}

function createAppI18n(options: Pick<I18nOptions, 'locale' | 'numerals' | 'gender'>): I18n {
  if (!__DEV__) return createI18n(options);
  const onProblem = (key: string, reason: string) => console.warn(`Message ${key} is ${reason}`);
  // Expo puts the value here when it builds the bundle, but only for this exact notation.
  const pseudo: unknown = process.env.EXPO_PUBLIC_PSEUDO_LOCALE;
  if (pseudo === 'en-XA' || pseudo === 'ar-XB') return createPseudoI18n(pseudo, onProblem);
  return createI18n({ ...options, onProblem });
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

export function useLanguageSync(): LanguageSync {
  const sync = useContext(LanguageSyncContext);
  if (!sync) throw new Error('useLanguageSync needs an I18nProvider above it');
  return sync;
}
