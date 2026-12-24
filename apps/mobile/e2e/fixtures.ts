// SPDX-License-Identifier: AGPL-3.0-only
// The `test` of every spec: the language of the project, an API without counted requests for each worker, and a
// failure on every violation of the security policy that the `web` image sends (T0.7-28).
import { test as base, expect } from '@playwright/test';
import { type Language, LANGUAGES, type Words } from './languages';
import { quarantined, skipReason, testName } from './quarantine';
import { restartApi } from './stack';

const QUARANTINED = quarantined();

export interface Options {
  /** Set by each project of playwright.config.ts. */
  language: Language;
}

/** What Chromium logs for a refused load, and what the listener of `cspGuard` logs in every engine. */
const VIOLATION = /Content Security Policy|CSP violation/i;

export const test = base.extend<
  { words: Words; quarantine: void; cspGuard: void },
  Options & { freshApi: void }
>({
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
  // F0.7 AC 13. Firefox and WebKit log no refusal that Playwright sees, so every page reports them itself. A violation
  // in PowerSync's shared worker reaches no page: there the sync of csp.spec.ts fails instead.
  cspGuard: [
    async ({ context }, run) => {
      const violations: string[] = [];
      await context.addInitScript(() => {
        document.addEventListener('securitypolicyviolation', (event) => {
          const { effectiveDirective, blockedURI, sourceFile, lineNumber } = event;
          console.error(
            `CSP violation: ${effectiveDirective} refused ${blockedURI} (${sourceFile}:${String(lineNumber)})`,
          );
        });
      });
      context.on('console', (message) => {
        if (VIOLATION.test(message.text())) violations.push(message.text());
      });
      await run();
      expect(violations, 'infra/web/csp.json refused something the app does').toEqual([]);
    },
    { auto: true },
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

export { expect };
