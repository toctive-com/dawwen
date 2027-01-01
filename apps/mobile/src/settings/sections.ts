// SPDX-License-Identifier: AGPL-3.0-only
// What the app adds to the sections of Settings of packages/core (F0.9, T0.9-01): an icon per section and the texts that
// settings search reads. The sections themselves, their order and their links come from `SETTINGS_SECTIONS`.
import { SETTINGS_SECTIONS, type SettingsSearchEntry, type SettingsSection } from '@dawwen/core';
import { createI18n, type I18n, LOCALES } from '@dawwen/i18n';
import type { IconName } from '@dawwen/ui';
import { keyOf } from '../shell/destinations';

/** Every section has one (tested). */
export const SECTION_ICONS: Readonly<Record<string, IconName>> = {
  account: 'user-round',
  language: 'languages',
  time: 'clock',
  prayer: 'moon',
  workday: 'briefcase',
  notifications: 'bell',
  workspaces: 'layout-grid',
  capture: 'mic',
  accessibility: 'accessibility',
  privacy: 'shield',
  agent: 'bot',
  'ai-models': 'cpu',
  usage: 'wallet',
  about: 'info',
};

export const sectionIconOf = (section: SettingsSection): IconName =>
  SECTION_ICONS[section.id] ?? 'settings';

/** The translators of every language, made once: search reads Arabic and English whatever the interface speaks. */
let everyLanguage: readonly I18n[] | undefined;
const translators = () => (everyLanguage ??= LOCALES.map((locale) => createI18n({ locale })));

/**
 * The texts of each section for settings search. `i18n` is the one of the interface, so a pseudo-locale build still
 * finds what it shows.
 */
export function searchEntriesOf(i18n: I18n): SettingsSearchEntry[] {
  const all = [i18n, ...translators()];
  const textsOf = (key: string) => [...new Set(all.map(({ t }) => t(keyOf(key))))];
  return SETTINGS_SECTIONS.map((section) => ({
    section,
    titles: textsOf(section.title_key),
    others: [...textsOf(section.summary_key), ...textsOf(section.keywords_key)],
  }));
}
