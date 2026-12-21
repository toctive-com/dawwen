// SPDX-License-Identifier: AGPL-3.0-only
import { readdirSync, readFileSync } from 'node:fs';
import { AxeBuilder } from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// One width in each class of windows (`WINDOW_WIDTHS`), as in the toolbar of the gallery.
const WIDTHS = [390, 720, 1024];
const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

interface Story {
  id: string;
  tags: string[];
}

const { entries } = JSON.parse(
  readFileSync(new URL('../build/gallery/index.json', import.meta.url), 'utf8'),
) as { entries: Record<string, Story> };

const views = Object.values(entries).flatMap(({ id, tags }) =>
  (tags.includes('all-widths') ? WIDTHS : WIDTHS.slice(0, 1)).flatMap((width) =>
    ['ar', 'en'].flatMap((locale) =>
      ['light', 'dark'].map((theme) => ({
        name: [id, locale, theme, String(width)].join('-'),
        opensWithPress: tags.includes('press-first'),
        id,
        width,
        locale,
        theme,
      })),
    ),
  ),
);

test('each picture belongs to a story', () => {
  const pictures = readdirSync(new URL('pictures', import.meta.url));
  const names = new Set(views.map(({ name }) => `${name}.png`));
  expect(pictures.filter((picture) => !names.has(picture))).toEqual([]);
});

test.describe('[F0.2-AC1] each story looks as on its picture and has no accessibility error', () => {
  for (const { name, opensWithPress, id, width, locale, theme } of views) {
    test(name, async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text());
      });
      await page.setViewportSize({ width, height: 844 });
      await page.goto(
        `/iframe.html?id=${id}&viewMode=story&globals=locale:${locale};theme:${theme}`,
      );
      await expect(page.locator('body.sb-show-main')).toBeAttached();
      await expect(page.locator('html')).toHaveAttribute('dir', locale === 'ar' ? 'rtl' : 'ltr');
      if (opensWithPress) await page.getByRole('button').first().click();
      await page.evaluate(() => document.fonts.ready);
      // Storybook shows an error on a page of its own, which could become the picture.
      await expect(page.locator('body.sb-show-errordisplay')).not.toBeAttached();
      await expect(
        page.locator('#storybook-root :is(span, svg, [dir="auto"]):visible'),
      ).not.toHaveCount(0);

      await expect(page).toHaveScreenshot(`${name}.png`, { fullPage: true });
      const { violations } = await new AxeBuilder({ page }).withTags(WCAG).analyze();
      const found = violations.map(({ id: rule, nodes }) => ({
        rule,
        parts: nodes.map(({ html }) => html),
      }));
      expect(found).toEqual([]);
      expect(errors).toEqual([]);
    });
  }
});
