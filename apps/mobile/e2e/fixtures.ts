// SPDX-License-Identifier: AGPL-3.0-only
// The `test` of every spec: the language of the project, and an API without counted requests for each worker.
import { test as base } from '@playwright/test';
import { type Language, LANGUAGES, type Words } from './languages';
import { quarantined, skipReason, testName } from './quarantine';
import { restartApi } from './stack';

const QUARANTINED = quarantined();

export interface Options {
  /** Set by each project of playwright.config.ts. */
  language: Language;
}

export const test = base.extend<{ words: Words; quarantine: void }, Options & { freshApi: void }>({
  language: ['ar', { scope: 'worker', option: true }],
  // One worker runs one project, and a new worker starts after a failed test, so each gets the limits of sign-in to
  // itself. A run of all projects against one stack would otherwise exceed them.
  freshApi: [
    // Playwright reads the fixtures a function needs from its first parameter, which must be a pattern.
    // eslint-disable-next-line no-empty-pattern
    async ({}, run) => {
      await restartApi();
      await run();
    },
    { scope: 'worker', auto: true, timeout: 60_000 },
  ],
  words: async ({ language }, provide) => {
    await provide(LANGUAGES[language]);
  },
  // Skips a test by the list of quarantine.json and the variable QUARANTINE (quarantine.ts).
  quarantine: [
    // eslint-disable-next-line no-empty-pattern
    async ({}, run, testInfo) => {
      const reason = skipReason(
        process.env['QUARANTINE'] as string | undefined,
        testName(testInfo.titlePath),
        QUARANTINED,
      );
      testInfo.skip(reason !== undefined, reason);
      await run();
    },
    { auto: true },
  ],
});

export { expect } from '@playwright/test';
