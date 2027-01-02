// SPDX-License-Identifier: AGPL-3.0-only
// The brief player (E5 F5.2 Behavior 6, T5.2-06) in the browser, in both directions: briefs that the worker wrote arrive
// through PowerSync; their parts are chapters with their transcript, an Arabic brief reads from the right in either
// interface, «رد» hands over to capture, and reading a text-only brief reaches the server as `brief.markPlayed`. This build
// has no audio source yet (presigned URLs and the prefetch are T5.2-08), so it says so and shows the transcript; playing,
// the highlight, the speeds and resume are tested with a fake sound in test/brief.test.tsx.
import { AxeBuilder } from '@axe-core/playwright';
import { expect, test } from './fixtures';
import { addBrief, briefOnServer, restartPowerSync } from './stack';
import { newOwner, signInByCode } from './steps';

// After `freshApi` of fixtures.ts, which gave the API new keys: the briefs need the sync.
test.beforeAll(restartPowerSync);

const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

/** Written out, not taken from the catalogs, so a wrong entry there fails a test. */
const WORDS = {
  ar: {
    brief: 'ملخص الصبح',
    player: 'مشغّل الملخص',
    greeting: 'صباح الخير',
    top3: 'أهم 3 حاجات',
    reply: 'رد',
    noAudio: 'صوت الملخص لسه مش على الجهاز ده. النص موجود تحت.',
    textOnly: 'الملخص مكتوب النهارده، من غير صوت.',
  },
  en: {
    brief: 'Morning brief',
    player: 'Brief player',
    greeting: 'Good morning',
    top3: 'Top 3',
    reply: 'Reply',
    noAudio: "The brief's audio isn't on this device yet. The transcript is below.",
    textOnly: "Today's brief is text only, without audio.",
  },
} as const;

/** The day `days` from today in Cairo, the zone of the browser and of a fresh owner. */
function dayIn(days: number): string {
  const moment = new Date(Date.now() + days * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(moment);
}

test('[F5.2] the brief: chapters and transcript from the sync, «رد», and a read brief reaches the server', async ({
  page,
  words,
  language,
}) => {
  const own = WORDS[language];
  const email = await newOwner(language);
  await signInByCode(page, words, email);
  const [today, yesterday] = [dayIn(0), dayIn(-1)];
  await addBrief(email, { date: yesterday, locale: 'ar', status: 'ready' });
  await addBrief(email, { date: today, locale: language, status: 'text_only' });

  await test.step('yesterday’s Arabic brief: its parts, from the right in both interfaces', async () => {
    await page.goto(`/brief/${yesterday}`);
    const player = page.getByRole('region', { name: own.player });
    await expect(player).toBeVisible();
    await expect(page.getByRole('heading', { name: own.brief })).toBeVisible();
    await expect(player.getByRole('button', { name: `${own.greeting} 0:00` })).toBeVisible();
    await expect(player.getByRole('button', { name: `${own.top3} 0:08` })).toBeVisible();
    const text = page.getByTestId('brief-text-1');
    await expect(text).toHaveText('أهم حاجة تكلّم المورد.');
    await expect(text).toHaveCSS('direction', 'rtl');
    // No audio on this device yet: the reason, and the transcript without controls.
    await expect(page.getByTestId('brief-notice')).toHaveText(own.noAudio);
    await expect(page.getByTestId('brief-play')).toHaveCount(0);
    const { violations } = await new AxeBuilder({ page }).withTags(WCAG).analyze();
    expect(violations.map(({ id }) => id)).toEqual([]);
  });

  await test.step('«رد» opens capture over the brief', async () => {
    await page.getByRole('button', { name: own.reply }).click();
    await expect(page.getByRole('dialog', { name: words.quickCapture })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: words.quickCapture })).toHaveCount(0);
  });

  await test.step('opening it and «رد» are no play: the server still has it unplayed', async () => {
    // A write would be uploaded within a few seconds (the text-only brief below is). The row must say unplayed on
    // every read over that time, so a late upload fails the step instead of slipping past one read.
    const reads: string[] = [];
    await expect
      .poll(
        async () => {
          reads.push(await briefOnServer(email, yesterday));
          return reads.length;
        },
        { timeout: 20_000, intervals: [1_000] },
      )
      .toBeGreaterThanOrEqual(8);
    expect(new Set(reads)).toEqual(new Set(['f|0']));
  });

  await test.step('today’s text-only brief, from the link of the notification, is read and marked played', async () => {
    await page.goto('/brief/today?autoplay=1');
    await expect(page.getByTestId('brief-notice')).toHaveText(own.textOnly);
    await expect(page.getByTestId('brief-text-0')).toHaveCSS(
      'direction',
      language === 'ar' ? 'rtl' : 'ltr',
    );
    await expect.poll(() => briefOnServer(email, today), { timeout: 20_000 }).toBe('t|0');
  });
});
