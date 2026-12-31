// SPDX-License-Identifier: AGPL-3.0-only
// «بلّغ عن مشكلة» (E0 F0.9, T0.9-16) in the browser: Settings → About opens the sheet, which shows the ids it will put in
// the draft and opens the `dogfood-capture` form on GitHub in a new tab with ids only. Nothing leaves the app by itself:
// the page makes no request to GitHub. The rules of the draft are unit tests (packages/core, apps/mobile/test).
import { AxeBuilder } from '@axe-core/playwright';
import { expect, test } from './fixtures';
import { newOwner, signInByCode } from './steps';

const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

/** Written out, not taken from packages/i18n, so a wrong entry in a catalog fails the test. */
const WORDS = {
  ar: { report: 'بلّغ عن مشكلة', open: 'فتح المسودة على GitHub', details: 'إيه اللي حصل؟' },
  en: { report: 'Report a problem', open: 'Open the draft on GitHub', details: 'What went wrong?' },
} as const;

declare global {
  interface Window {
    openedUrls?: string[];
  }
}

test('[T0.9-16] Settings → About drafts a dogfood-capture issue with ids only and sends nothing', async ({
  page,
  words,
  language,
}) => {
  const say = WORDS[language];
  // The new tab is not followed to GitHub: the address it would open is what the test reads.
  await page.addInitScript(() => {
    window.open = (url) => {
      window.openedUrls = [...(window.openedUrls ?? []), String(url)];
      return null;
    };
  });
  const toGitHub: string[] = [];
  page.on('request', (request) => {
    const { hostname } = new URL(request.url());
    if (hostname === 'github.com' || hostname.endsWith('.github.com')) toGitHub.push(request.url());
  });

  await signInByCode(page, words, await newOwner(language));
  await page.goto('/settings/about');
  await expect(page.getByRole('heading', { name: words.aboutSection, exact: true })).toBeVisible();
  await page.getByRole('button', { name: say.report, exact: true }).click();

  const ids = page.getByTestId('report-ids');
  await expect(ids.getByText('platform: web', { exact: true })).toBeVisible();
  await expect(ids.getByText(`locale: ${language}`, { exact: true })).toBeVisible();
  // The sheet fades in (the CSS animation of the Modal): checked half-way, its text blends with the backdrop and fails
  // contrast. Axe looks once every finite animation has ended; endless ones (a spinner) never do.
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every(
        (animation) =>
          animation.playState !== 'running' ||
          animation.effect?.getTiming().iterations === Infinity,
      ),
  );
  const { violations } = await new AxeBuilder({ page })
    .include('[data-testid="report-ids"]')
    .withTags(WCAG)
    .analyze();
  expect(violations.map(({ id, nodes }) => `${id}: ${String(nodes.length)}`)).toEqual([]);

  await page.getByLabel(say.details).fill('wrong filing');
  await page.getByRole('button', { name: say.open, exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.openedUrls ?? [])).toHaveLength(1);
  const [opened = ''] = await page.evaluate(() => window.openedUrls ?? []);
  const url = new URL(opened);
  expect(`${url.origin}${url.pathname}`).toBe('https://github.com/toctive-com/dawwen/issues/new');
  expect(url.searchParams.get('template')).toBe('dogfood-capture.yml');
  expect(url.searchParams.get('what')).toBe('wrong filing');
  // Every line of the ids is `key: value` with a value that is an id, never text.
  for (const line of (url.searchParams.get('ids') ?? '').split('\n')) {
    expect(line).toMatch(/^[a-z_]+: [0-9A-Za-z._+-]+$/);
  }
  // The sheet closed, and nothing was sent from the app.
  await expect(ids).toBeHidden();
  expect(toGitHub).toEqual([]);
});
