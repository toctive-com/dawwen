// SPDX-License-Identifier: AGPL-3.0-only
// Settings → Assistant → reply voice (E3 F3.3, T3.3-06) in the browser: the defaults of a fresh account, a new mode and
// speed that come back from the server after a reload, and no accessibility error, in both directions. The rules are
// unit tests (apps/mobile/test/reply-voice.test.tsx, packages/core/src/settings/reply-voice.test.ts).
import { AxeBuilder } from '@axe-core/playwright';
import { expect, test } from './fixtures';
import { restartPowerSync } from './stack';
import { newOwner, signInByCode } from './steps';

// After `freshApi` of fixtures.ts, which gave the API new keys: the choices need the synced settings row.
test.beforeAll(restartPowerSync);

const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

/** Written out, not taken from the catalogs, so a wrong entry there fails a test. */
const WORDS = {
  ar: {
    heading: 'المساعد',
    mode: 'الرد بالصوت',
    auto: 'تلقائي',
    never: 'أبدًا',
    voice: 'الصوت',
    defaultVoice: 'صوت دوّن',
    speed: 'سرعة الكلام',
    normal: '1×',
    fast: '1.25×',
  },
  en: {
    heading: 'Assistant',
    mode: 'Spoken replies',
    auto: 'Automatic',
    never: 'Never',
    voice: 'Voice',
    defaultVoice: "Dawwen's voice",
    speed: 'Speaking speed',
    normal: '1×',
    fast: '1.25×',
  },
} as const;

test('[T3.3-06] Assistant: reply voice mode, voice and speed are saved to the account', async ({
  page,
  words,
  language,
}) => {
  const say = WORDS[language];
  await signInByCode(page, words, await newOwner(language));
  await page.goto('/settings/agent');
  await expect(page.getByRole('heading', { name: say.heading, exact: true })).toBeVisible();
  const group = (name: string) => page.getByRole('radiogroup', { name, exact: true });
  const radio = (name: string, option: string) =>
    group(name).getByRole('radio', { name: option, exact: true });

  await test.step('a fresh account speaks automatically, with the voice of Dawwen, at normal speed', async () => {
    await expect(radio(say.mode, say.auto)).toBeChecked();
    await expect(radio(say.voice, say.defaultVoice)).toBeChecked();
    await expect(radio(say.speed, say.normal)).toBeChecked();
  });

  await test.step('never and a faster speed come back from the account after a reload', async () => {
    await radio(say.mode, say.never).click();
    await radio(say.speed, say.fast).click();
    await expect(radio(say.mode, say.never)).toBeChecked();
    await expect(radio(say.speed, say.fast)).toBeChecked();
    // As in sync.spec.ts: the page goes away once nothing waits, not in the middle of its sync.
    await expect(page.getByTestId('sync-status')).toHaveAccessibleName(words.synced, {
      timeout: 30_000,
    });
    await page.reload();
    await expect(radio(say.mode, say.never)).toBeChecked();
    await expect(radio(say.speed, say.fast)).toBeChecked();
  });

  await test.step('no accessibility error', async () => {
    const { violations } = await new AxeBuilder({ page })
      .include('[data-testid="screen-settings-section"]')
      .withTags(WCAG)
      .analyze();
    expect(violations.map(({ id, nodes }) => `${id}: ${String(nodes.length)}`)).toEqual([]);
  });
});
