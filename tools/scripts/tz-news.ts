// SPDX-License-Identifier: AGPL-3.0-only

export interface TzRelease {
  version: string;
  /** What it changes for times that are still to come. */
  future: string;
}

/** The releases in the news of the time-zone database that are newer than `bundled`, newest first. */
export function newerReleases(news: string, bundled: string): TzRelease[] {
  const parts = news.split(/^Release (\d{4}[a-z]+) - .*$/m).slice(1);
  const releases: TzRelease[] = [];
  for (let i = 0; i < parts.length; i += 2) {
    const version = parts[i] ?? '';
    if (version === bundled) return releases;
    // Every section is a title with two spaces before it. Some are "Changes to past and future timestamps".
    const sections = (parts[i + 1] ?? '').split(/^ {2}(?=\S)/m);
    const future = sections
      .filter((section) => /^Changes .*future/.test(section))
      .map((section) => section.slice(section.indexOf('\n')).trim());
    releases.push({ version, future: future.join('\n') });
  }
  throw new Error(`The news has no release ${bundled}`);
}

export const concernsEgypt = ({ future }: TzRelease) => /\b(Egypt|Cairo)/.test(future);
