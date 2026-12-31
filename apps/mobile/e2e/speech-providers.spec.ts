// SPDX-License-Identifier: AGPL-3.0-only
// Settings → AI models → speech providers (F0.9, T0.9-09) against the real API: a key is pasted once, stored, replaced and
// deleted, and the page never shows it again, not even after a reload. The connection test is not pressed here: it would
// reach the provider, and the stack has no key of a real one (the API tests cover it with a fake provider).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from './fixtures';
import { newOwner, signInByCode } from './steps';

/** The words of the section, from the catalog the app uses, so this spec needs no copy of them. */
function wordsOf(language: string): (key: string) => string {
  const catalog = JSON.parse(
    readFileSync(
      join(import.meta.dirname, '../../../packages/i18n/catalogs', language, 'speech.json'),
      'utf8',
    ),
  ) as Record<string, string | undefined>;
  return (key) => {
    const text = catalog[key];
    if (text === undefined) throw new Error(`speech.${key} is not in the ${language} catalog`);
    return text;
  };
}

/** Made up: no provider knows it. */
const KEY = ['e2e', 'fake', 'speech', 'key', 'never', 'shown'].join('-');
const OTHER_KEY = ['e2e', 'second', 'fake', 'speech', 'key'].join('-');

test('[F0.9] the owner stores a speech key that is never shown again, replaces it and deletes it', async ({
  page,
  words,
  language,
}) => {
  const say = wordsOf(language);
  await signInByCode(page, words, await newOwner(language));
  await page.goto('/settings/ai-models');
  const section = page.getByTestId('speech-providers');
  await expect(section.getByRole('heading', { name: say('heading') })).toBeVisible();
  await expect(section.getByTestId('speech-cost-rule')).toBeVisible();

  const google = section.getByTestId('speech-google');
  await expect(google.getByText(say('key_none'))).toBeVisible();
  await google.getByRole('radio', { name: say('on') }).click();
  await expect(google.getByText(say('state_needs_key'))).toBeVisible();

  await google.getByLabel(say('key_label')).fill(KEY);
  await google.getByRole('button', { name: say('key_save'), exact: true }).click();
  await expect(page.getByText(say('key_saved'), { exact: true })).toBeVisible();
  await expect(google.getByText(say('state_ready'))).toBeVisible();
  await expect(google.getByLabel(say('key_label'))).toHaveCount(0);

  // After a reload the page knows only that a key is set.
  await page.reload();
  await expect(google.getByText(say('state_ready'))).toBeVisible();
  await expect(page.locator('body')).not.toContainText(KEY);

  await google.getByRole('button', { name: say('key_replace'), exact: true }).click();
  await google.getByLabel(say('key_label')).fill(OTHER_KEY);
  await google.getByRole('button', { name: say('key_save'), exact: true }).click();
  await expect(google.getByRole('button', { name: say('key_replace'), exact: true })).toBeVisible();
  await expect(page.locator('body')).not.toContainText(OTHER_KEY);

  await google.getByRole('button', { name: say('key_remove'), exact: true }).click();
  await expect(page.getByText(say('key_removed'), { exact: true })).toBeVisible();
  await expect(google.getByText(say('state_needs_key'))).toBeVisible();
});
