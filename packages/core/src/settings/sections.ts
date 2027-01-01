// SPDX-License-Identifier: AGPL-3.0-only
// The sections of Settings (E0 F0.9 Behavior "Information architecture", T0.9-01), in the order the spec lists them. The
// list on a phone, the start pane on a wide window, settings search and the links `dawwen://settings/<section>` are all
// made from this table. A section whose task has not shipped is still listed: its screen says it is coming, so the
// setup cards of F4.7 and the agent (F0.9 AC 5) can already link to it. Its task replaces the placeholder in the app.
import { normalizeArabic } from '../text/normalize.js';

export interface SettingsSection {
  /** Stable: the last part of `dawwen://settings/<id>`, tests and the setup steps of F4.7 use it. */
  id: string;
  /** The name of the row and the heading of the section. */
  title_key: string;
  /** One line under the name: what the section holds. */
  summary_key: string;
  /**
   * Comma-separated words people search for that are not in the name or the summary, such as «فجر» for Time & prayer.
   * Search reads them in Arabic and English whatever the language of the interface.
   */
  keywords_key: string;
  /** The feature that owns what is in the section. */
  owner: string;
  /** The plan tasks that build the section; until they ship it is a placeholder. */
  tasks: readonly string[];
  /** A section owned by another destination: Settings links to its route instead of holding it. */
  linksTo?: string;
}

/** Ids are path segments of a link: lower-case words with hyphens. */
const ID = /^[a-z][a-z-]*$/;

const section = (
  id: string,
  owner: string,
  tasks: readonly string[],
  keys: Pick<SettingsSection, 'title_key' | 'summary_key' | 'keywords_key'>,
  linksTo?: string,
): SettingsSection => Object.freeze({ id, owner, tasks, ...keys, ...(linksTo && { linksTo }) });

/** The information architecture of F0.9: Account first, About last. */
export const SETTINGS_SECTIONS: readonly SettingsSection[] = Object.freeze([
  section('account', 'F0.4', ['T0.4-09', 'T0.4-12'], {
    title_key: 'settings.section_account',
    summary_key: 'settings.section_account_summary',
    keywords_key: 'settings.section_account_keywords',
  }),
  section('language', 'F0.9', ['T0.9-02'], {
    title_key: 'settings.section_language',
    summary_key: 'settings.section_language_summary',
    keywords_key: 'settings.section_language_keywords',
  }),
  section('time', 'F0.9', ['T0.9-03', 'T0.9-13'], {
    title_key: 'settings.section_time',
    summary_key: 'settings.section_time_summary',
    keywords_key: 'settings.section_time_keywords',
  }),
  // «الصلاة والمواسم»: the values of the prayer features; their switches stay in Time & prayer (T0.9-13).
  section('prayer', 'F5.6', ['T5.6-05'], {
    title_key: 'settings.section_prayer',
    summary_key: 'settings.section_prayer_summary',
    keywords_key: 'settings.section_prayer_keywords',
  }),
  section('workday', 'F0.9', ['T0.9-04'], {
    title_key: 'settings.section_workday',
    summary_key: 'settings.section_workday_summary',
    keywords_key: 'settings.section_workday_keywords',
  }),
  section('notifications', 'F4.3', ['T4.3-18'], {
    title_key: 'settings.section_notifications',
    summary_key: 'settings.section_notifications_summary',
    keywords_key: 'settings.section_notifications_keywords',
  }),
  section(
    'workspaces',
    'F4.1',
    [],
    {
      title_key: 'settings.section_workspaces',
      summary_key: 'settings.section_workspaces_summary',
      keywords_key: 'settings.section_workspaces_keywords',
    },
    '/w',
  ),
  section('capture', 'F1.1', ['T1.4-09', 'T1.5-09', 'T1.7-06', 'T1.8-04'], {
    title_key: 'settings.section_capture',
    summary_key: 'settings.section_capture_summary',
    keywords_key: 'settings.section_capture_keywords',
  }),
  section('accessibility', 'F0.9', ['T0.9-14'], {
    title_key: 'settings.section_accessibility',
    summary_key: 'settings.section_accessibility_summary',
    keywords_key: 'settings.section_accessibility_keywords',
  }),
  section('privacy', 'F0.9', ['T0.9-10', 'T0.9-17'], {
    title_key: 'settings.section_privacy',
    summary_key: 'settings.section_privacy_summary',
    keywords_key: 'settings.section_privacy_keywords',
  }),
  section('agent', 'F0.9', ['T0.9-15', 'T3.3-06'], {
    title_key: 'settings.section_agent',
    summary_key: 'settings.section_agent_summary',
    keywords_key: 'settings.section_agent_keywords',
  }),
  section('ai-models', 'F0.9', ['T0.9-07', 'T0.9-08', 'T0.9-09'], {
    title_key: 'settings.section_ai_models',
    summary_key: 'settings.section_ai_models_summary',
    keywords_key: 'settings.section_ai_models_keywords',
  }),
  section('usage', 'F0.8', ['T0.8-09'], {
    title_key: 'settings.section_usage',
    summary_key: 'settings.section_usage_summary',
    keywords_key: 'settings.section_usage_keywords',
  }),
  section('about', 'F0.9', ['T0.9-01'], {
    title_key: 'settings.section_about',
    summary_key: 'settings.section_about_summary',
    keywords_key: 'settings.section_about_keywords',
  }),
]);

for (const { id } of SETTINGS_SECTIONS) {
  if (!ID.test(id)) throw new Error(`Settings section ${id}: the id is not lower-case words`);
}
if (new Set(SETTINGS_SECTIONS.map(({ id }) => id)).size !== SETTINGS_SECTIONS.length) {
  throw new Error('Two settings sections have the same id');
}

/** The ids, for the `section` parameter of the link `dawwen://settings/:section`. */
export const SETTINGS_SECTION_IDS = SETTINGS_SECTIONS.map(({ id }) => id) as [string, ...string[]];

export const settingsSectionOf = (id: string): SettingsSection | undefined =>
  SETTINGS_SECTIONS.find((candidate) => candidate.id === id);

/** The texts of one section that search reads: its name, summary and keywords, in every language given. */
export interface SettingsSearchEntry {
  section: SettingsSection;
  /** The names, by language. A hit here ranks first. */
  titles: readonly string[];
  /** Summaries and keywords, by language. */
  others: readonly string[];
}

export interface SettingsSearchHit {
  section: SettingsSection;
  /** Whether every word of the query is in a name. */
  isTitleHit: boolean;
}

/** Words of folded text: letters and digits only, so «الصلاة،» and "prayer," still match. */
const wordsOf = (text: string): string[] =>
  normalizeArabic(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/**
 * Arabic writes «ال» in front of a word, and «و», «ف», «ب» or «ك» before it: a search for «صلاه» still finds «والصلاه».
 * «ل» + «ال» is written «لل» without the alef, and before a word that starts with «ل» the article's «ل» merges into
 * it: «للعمل» is ل + العمل but «للغه» is ل + اللغه. So «لل» gives two stems, the rest and «ل» + the rest.
 */
const ARTICLE = /^(?:[وفبك]?ال|[وف]?لل)/u;
const MIN_STEM = 2;
const forms = (word: string): string[] => {
  const prefix = ARTICLE.exec(word)?.[0];
  if (prefix === undefined) return [word];
  const rest = word.slice(prefix.length);
  const stems = prefix.endsWith('لل') ? [rest, `ل${rest}`] : [rest];
  return [word, ...stems.filter((stem) => stem.length >= MIN_STEM)];
};

/** Every word of the query starts some word of the texts, after the Arabic fold of search (`normalizeArabic`). */
function matches(query: readonly string[], texts: readonly string[]): boolean {
  const words = texts.flatMap(wordsOf).flatMap(forms);
  return query.every((part) =>
    forms(part).some((form) => words.some((word) => word.startsWith(form))),
  );
}

/**
 * Settings search: the sections whose texts hold every word of the query as the start of a word, in either language and
 * whatever the marks, hamza or alef forms. Sections hit in their name come first; otherwise the IA order stays. An empty
 * query lists every section.
 */
export function searchSettings(
  entries: readonly SettingsSearchEntry[],
  query: string,
): SettingsSearchHit[] {
  const parts = wordsOf(query);
  if (parts.length === 0) return entries.map(({ section }) => ({ section, isTitleHit: false }));
  const hits: SettingsSearchHit[] = [];
  for (const { section, titles, others } of entries) {
    if (matches(parts, titles)) hits.push({ section, isTitleHit: true });
    else if (matches(parts, [...titles, ...others])) hits.push({ section, isTitleHit: false });
  }
  return hits.toSorted((a, b) => Number(b.isTitleHit) - Number(a.isTitleHit));
}
