// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from 'vitest';
import {
  SETTINGS_SECTION_IDS,
  SETTINGS_SECTIONS,
  type SettingsSearchEntry,
  searchSettings,
  settingsSectionOf,
} from '../index.js';

test('[T0.9-01] the sections follow the information architecture of F0.9, Account first and About last, with Prayer & seasons of F5.6 after Time & prayer', () => {
  expect(SETTINGS_SECTION_IDS).toEqual([
    'account',
    'language',
    'time',
    'prayer',
    'workday',
    'notifications',
    'workspaces',
    'capture',
    'accessibility',
    'privacy',
    'agent',
    'ai-models',
    'usage',
    'about',
  ]);
});

test('each section has its own keys in the settings namespace and an owner', () => {
  const keys = SETTINGS_SECTIONS.flatMap((s) => [s.title_key, s.summary_key, s.keywords_key]);
  expect(new Set(keys).size).toBe(keys.length);
  for (const key of keys) expect(key).toMatch(/^settings\.section_[a-z_]+$/);
  for (const s of SETTINGS_SECTIONS) {
    expect(s.owner, s.id).toMatch(/^F\d+\.\d+$/);
    for (const task of s.tasks) expect(task, s.id).toMatch(/^T\d+\.\d+-\d+$/);
  }
});

test('Workspaces is owned by F4.1 and only links to it; the others hold their settings', () => {
  expect(SETTINGS_SECTIONS.filter((s) => s.linksTo).map((s) => [s.id, s.linksTo])).toEqual([
    ['workspaces', '/w'],
  ]);
  expect(settingsSectionOf('usage')?.owner).toBe('F0.8');
  expect(settingsSectionOf('letters')).toBeUndefined();
});

test('the table cannot be changed by a reader', () => {
  const [first] = SETTINGS_SECTIONS;
  expect(Object.isFrozen(SETTINGS_SECTIONS)).toBe(true);
  expect(Object.isFrozen(first)).toBe(true);
});

const sectionOf = (id: string) => {
  const found = settingsSectionOf(id);
  if (!found) throw new Error(`No section ${id}`);
  return found;
};

/** Made-up texts in the shape the app builds them from both catalogs. */
const ENTRIES: SettingsSearchEntry[] = [
  {
    section: sectionOf('language'),
    titles: ['اللغة والمنطقة', 'Language & region'],
    others: [
      'اللغة، الأرقام، المظهر',
      'Language, numerals, theme',
      'توقيت, dark mode',
      'مناسب للون',
    ],
  },
  {
    section: sectionOf('time'),
    titles: ['الوقت والصلاة', 'Time & prayer'],
    others: [
      'المدينة ومواقيت الصلاة',
      'City and prayer times',
      'فجر، رمضان، جمعة',
      'fajr, ramadan',
    ],
  },
  {
    section: sectionOf('about'),
    titles: ['عن دوّن', 'About Dawwen'],
    others: ['الإصدار والترخيص', 'Version and licence', 'AGPL, source'],
  },
];
const ids = (query: string) => searchSettings(ENTRIES, query).map((hit) => hit.section.id);

test('an empty query lists every section in order', () => {
  expect(ids('')).toEqual(['language', 'time', 'about']);
  expect(ids('  ،  ')).toEqual(['language', 'time', 'about']);
});

test.each([
  ['a word of a name, in English', 'prayer', ['time']],
  ['the start of a word, whatever its case', 'LANG', ['language']],
  ['a keyword', 'ramadan', ['time']],
  ['«لل» + a word that starts with «ل»: «للغة» is ل + اللغة', 'للغة', ['language']],
  ['«ل» + a word that starts with «ل» in the text: «للون» is ل + اللون', 'لون', ['language']],
  ['«لل» in the query and in the text', 'للون', ['language']],
  ['«لل» + a word that does not start with «ل»: «للصلاة» is ل + الصلاة', 'للصلاة', ['time']],
  ['Arabic without the article, the hamza or the taa marbuta', 'صلاه', ['time']],
  ['Arabic with harakat and the alef of «أ»', 'الأرْقام', ['language']],
  ['Arabic in an English interface: both languages are searched', 'فجر', ['time']],
  ['every word must match', 'prayer ramadan', ['time']],
  ['words of different sections match none', 'prayer licence', []],
  ['nothing like it', 'zzz', []],
])('finds %s', (_, query, expected) => {
  expect(ids(query)).toEqual(expected);
});

test('a section hit in its name comes before one hit only in its other texts', () => {
  const [language, time] = ENTRIES as [SettingsSearchEntry, SettingsSearchEntry];
  const entries = [{ ...language, others: [...language.others, 'prayer'] }, time];
  expect(searchSettings(entries, 'prayer')).toEqual([
    { section: settingsSectionOf('time'), isTitleHit: true },
    { section: settingsSectionOf('language'), isTitleHit: false },
  ]);
});
