// SPDX-License-Identifier: AGPL-3.0-only
// Every section of Settings (F0.9, T0.9-11), in Arabic and in English: each opens from the list, is named by its heading,
// shows what it holds (its settings, a link to the destination that owns it, or "coming soon") and passes axe in the
// direction of the language (AC 6). On a phone-sized window each opens alone under a bar with its name, and Back returns
// to the list. The flows inside a section are in their own specs: time-settings, accessibility, ai-models,
// speech-providers, report-problem, devices and passkeys.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AxeBuilder } from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { newOwner, signInByCode } from './steps';

const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

/**
 * The sections in the order of packages/core/src/settings/sections.ts (Playwright loads specs as CommonJS, so the table
 * is not imported). settings.spec.ts counts them, so a new section fails there until it is added here.
 */
const SECTIONS: readonly { id: string; holds: 'settings' | 'link' | 'soon' }[] = [
  { id: 'account', holds: 'settings' },
  { id: 'language', holds: 'settings' },
  { id: 'time', holds: 'settings' },
  { id: 'prayer', holds: 'settings' },
  { id: 'workday', holds: 'settings' },
  { id: 'notifications', holds: 'soon' },
  { id: 'workspaces', holds: 'link' },
  { id: 'capture', holds: 'soon' },
  { id: 'accessibility', holds: 'settings' },
  { id: 'privacy', holds: 'soon' },
  { id: 'agent', holds: 'settings' },
  { id: 'ai-models', holds: 'settings' },
  { id: 'usage', holds: 'soon' },
  { id: 'about', holds: 'settings' },
];

/** A text of the app's catalogs, so this spec needs no copy of them. */
function catalogOf(language: string, namespace: string): (key: string) => string {
  const catalog = JSON.parse(
    readFileSync(
      join(__dirname, '../../../packages/i18n/catalogs', language, `${namespace}.json`),
      'utf8',
    ),
  ) as Record<string, string | undefined>;
  return (key) => {
    const text = catalog[key];
    if (text === undefined)
      throw new Error(`${namespace}.${key} is not in the ${language} catalog`);
    return text;
  };
}

const keyOf = (id: string) => `section_${id.replace(/-/g, '_')}`;

async function expectNoAxeViolation(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .include('[data-testid="screen-settings-section"]')
    .withTags(WCAG)
    .analyze();
  expect(violations.map(({ id, nodes }) => `${id}: ${String(nodes.length)}`)).toEqual([]);
}

// Fourteen sections with an axe scan each: longer than the default timeout on WebKit, which is the slowest engine.
test('[F0.9-AC6] every settings section opens, says what it holds and passes axe', async ({
  page,
  words,
  language,
}) => {
  test.slow();
  const settings = catalogOf(language, 'settings');
  const shell = catalogOf(language, 'shell');
  await signInByCode(page, words, await newOwner(language));
  const list = page.getByRole('list', { name: words.settingsSections, exact: true });
  const row = (id: string) => page.getByTestId(`settings-row-${id}`).getByRole('button');

  await page
    .getByRole('navigation', { name: words.navigation, exact: true })
    .getByRole('link', { name: words.settings, exact: true })
    .click();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(list.getByRole('button')).toHaveCount(SECTIONS.length);

  for (const { id, holds } of SECTIONS) {
    await test.step(`${id}: beside the list, in ${words.dir}`, async () => {
      const title = settings(keyOf(id));
      await row(id).click();
      await expect(page).toHaveURL(new RegExp(`/settings/${id}$`));
      await expect(page.locator('html')).toHaveAttribute('dir', words.dir);
      await expect(row(id)).toHaveAttribute('aria-current', 'page');
      const section = page.getByTestId(`settings-section-${id}`);
      await expect(section.getByRole('heading', { name: title, exact: true })).toBeVisible();
      await expect(
        section.getByText(settings(`${keyOf(id)}_summary`), { exact: true }),
      ).toBeVisible();
      const soon = section.getByTestId('settings-soon');
      const linked = section.getByTestId('settings-open-linked');
      if (holds === 'soon') {
        await expect(soon).toHaveText(shell('settings_section_soon'));
      } else if (holds === 'link') {
        await expect(linked).toBeVisible();
        await expect(soon).toHaveCount(0);
      } else {
        // A section with its settings shows neither placeholder.
        await expect(soon).toHaveCount(0);
        await expect(linked).toHaveCount(0);
      }
      await expectNoAxeViolation(page);
    });
  }

  await test.step('Workspaces is a link to the destination that owns it', async () => {
    await row('workspaces').click();
    await page.getByTestId('settings-open-linked').click();
    await expect(page).toHaveURL(/\/w$/);
  });
});

test('[F0.9] on a phone-sized window each section opens alone, and Back returns to the list', async ({
  page,
  words,
  language,
}) => {
  test.slow();
  const settings = catalogOf(language, 'settings');
  // Signed in at the desktop size of the project, as the other specs are; then the phone width.
  await signInByCode(page, words, await newOwner(language));
  await page.setViewportSize({ width: 390, height: 844 });
  const list = page.getByRole('list', { name: words.settingsSections, exact: true });
  const row = (id: string) => page.getByTestId(`settings-row-${id}`).getByRole('button');
  // One page load: each pass ends on the list, so the next section opens from it without a reload.
  await page.goto('/settings');
  await expect(list.getByRole('button')).toHaveCount(SECTIONS.length);
  for (const { id } of SECTIONS) {
    await test.step(id, async () => {
      await row(id).click();
      await expect(page).toHaveURL(new RegExp(`/settings/${id}$`));
      const screen = page.getByTestId('screen-settings-section');
      await expect(screen.getByTestId('screen-title')).toHaveText(settings(keyOf(id)));
      await expect(list).toBeHidden();
      await page.getByRole('button', { name: words.back, exact: true }).click();
      await expect(page).toHaveURL(/\/settings$/);
      await expect(list).toBeVisible();
    });
  }
});
