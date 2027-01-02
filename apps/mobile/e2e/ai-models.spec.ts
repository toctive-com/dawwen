// SPDX-License-Identifier: AGPL-3.0-only
// Settings → AI models (F0.9, T0.9-07) against the real API and the catalog seeded from the stored snapshot: the owner
// changes the main model of "extract items" through the filtered picker, confirms that it was not evaluated (no eval
// baseline exists yet), sees it kept after a reload, and resets the task to the default. No model is called.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AxeBuilder } from '@axe-core/playwright';
import { expect, test } from './fixtures';
import { newOwner, signInByCode } from './steps';

const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
/** In the catalog snapshot, with structured output, and not the default of `extract.items`. */
const CHOSEN = 'openai/gpt-6-luna';

/** The catalog of a namespace, as the app reads it. */
function catalogOf(language: string, namespace: string): Record<string, string | undefined> {
  return JSON.parse(
    readFileSync(
      join(__dirname, '../../../packages/i18n/catalogs', language, `${namespace}.json`),
      'utf8',
    ),
  ) as Record<string, string | undefined>;
}

/** How many tasks the screen lists: the catalog names each `TASK_KEYS` entry of packages/ai once, as `task.*`. */
function taskCount(language: string): number {
  return Object.keys(catalogOf(language, 'ai_models')).filter((key) => key.startsWith('task.'))
    .length;
}

/** The words of the section, from the catalog the app uses, so this spec needs no copy of them. */
function wordsOf(
  language: string,
  namespace = 'ai_models',
): (key: string, values?: Record<string, string>) => string {
  const catalog = catalogOf(language, namespace);
  return (key, values = {}) => {
    const text = catalog[key];
    if (text === undefined)
      throw new Error(`${namespace}.${key} is not in the ${language} catalog`);
    return text.replace(/\{(\w+)\}/g, (_, name: string) => values[name] ?? '');
  };
}

test('[F0.9-AC3] the owner picks an unevaluated model after confirming, keeps it, and resets the task', async ({
  page,
  words,
  language,
}) => {
  const say = wordsOf(language);
  await signInByCode(page, words, await newOwner(language));
  await page.goto('/settings/ai-models');
  const tasks = page.getByTestId('ai-tasks');
  await expect(tasks.getByRole('button')).toHaveCount(taskCount(language));
  const row = page.getByTestId('ai-task-extract.items');
  await expect(row).toContainText(say('task.extract_items'));
  await expect(row).toContainText(say('layer.default'));

  await test.step('the section passes axe in both directions', async () => {
    const { violations } = await new AxeBuilder({ page })
      .include('[data-testid="ai-models"]')
      .withTags(WCAG)
      .analyze();
    expect(violations.map(({ id, nodes }) => `${id}: ${String(nodes.length)}`)).toEqual([]);
  });

  await test.step('the picker offers only models the task can use, with their facts', async () => {
    await row.click();
    const editor = page.getByTestId('ai-task-editor-extract.items');
    await expect(editor.getByRole('heading', { name: say('task.extract_items') })).toBeVisible();
    await expect(editor.getByTestId('ai-task-save')).toBeDisabled();
    await editor.getByTestId('ai-change-primary').click();
    const picker = page.getByTestId('ai-model-picker');
    await picker.getByLabel(say('models_search')).fill(CHOSEN);
    const option = picker.getByTestId(`ai-model-option-${CHOSEN}`);
    await expect(option).toContainText(say('eval_not_evaluated'));
    await expect(option).toContainText(say('batch'));
    // A transcription model cannot give structured output, so `extract.items` never sees it (F0.9 AC 2).
    await picker.getByLabel(say('models_search')).fill('whisper');
    await expect(picker.getByText(say('models_empty'))).toBeVisible();
    await picker.getByLabel(say('models_search')).fill(CHOSEN);
    await option.click();
  });

  await test.step('saving asks first, because no eval result exists for the model', async () => {
    const editor = page.getByTestId('ai-task-editor-extract.items');
    await expect(editor.getByTestId('ai-chain-primary')).toContainText(CHOSEN);
    await editor.getByTestId('ai-task-save').click();
    await expect(page.getByText(say('unevaluated_title'))).toBeVisible();
    await page.getByTestId('ai-unevaluated-confirm').click();
    await expect(page.getByText(say('saved'), { exact: true })).toBeVisible();
    await expect(editor.getByTestId('ai-chain-primary')).toContainText(say('layer.tenant'));
  });

  await test.step('after a reload the choice is kept, and Reset to default takes it back', async () => {
    await page.reload();
    await expect(row).toContainText(CHOSEN);
    await expect(row).toContainText(say('layer.tenant'));
    await row.click();
    await page.getByTestId('ai-task-reset').click();
    await expect(page.getByText(say('reset_done'), { exact: true })).toBeVisible();
    await expect(page.getByTestId('ai-chain-primary')).toContainText('google/gemini-3.8-flash');
    await expect(page.getByTestId('ai-task-reset')).toHaveCount(0);
  });

  await test.step('the voice task names the way to each model and repeats the cost rule (D-105)', async () => {
    await page.getByRole('button', { name: say('back') }).click();
    await page.getByTestId('ai-task-tts.speak').click();
    await expect(page.getByTestId('ai-chain-primary')).toContainText('openrouter:');
    // The same rule as the speech providers below (D-105), one string for both.
    await expect(page.getByTestId('ai-tts-cost-rule')).toHaveText(
      wordsOf(language, 'speech')('cost_rule'),
    );
  });
});

/** The recorded answer of the sample `cleanup-fillers` (packages/pipeline/src/try/samples.ts). */
const CLEANED = 'لازم أكلم المورد بكرة عشان الطلبية بتاعة المنيو.';

test('[T0.9-08] the owner tries a model on a stored sample and sees both answers side by side', async ({
  page,
  words,
  language,
}) => {
  const say = wordsOf(language);
  await signInByCode(page, words, await newOwner(language));
  await page.goto('/settings/ai-models');
  await page.getByTestId('ai-task-text.cleanup').click();
  const editor = page.getByTestId('ai-task-editor-text.cleanup');
  await editor.getByTestId('ai-try-open').click();
  const trying = page.getByTestId('ai-try');
  await expect(trying.getByRole('radio').first()).toBeChecked();

  await test.step('the model to try comes from the same filtered picker, and the chain stays as it was', async () => {
    await trying.getByTestId('ai-try-choose').click();
    const picker = page.getByTestId('ai-model-picker');
    await picker.getByLabel(say('models_search')).fill(CHOSEN);
    await picker.getByTestId(`ai-model-option-${CHOSEN}`).click();
    await expect(trying.getByTestId('ai-try-model')).toContainText(CHOSEN);
    await expect(editor.getByTestId('ai-task-save')).toBeDisabled();
  });

  await test.step('both models answer with their cost and latency', async () => {
    await trying.getByTestId('ai-try-run').click();
    const current = page.getByTestId('ai-try-current');
    const tried = page.getByTestId('ai-try-tried');
    await expect(current).toContainText(say('try.current'));
    await expect(current.getByTestId('ai-try-current-text')).toHaveText(CLEANED);
    await expect(tried).toContainText(CHOSEN);
    await expect(tried.getByTestId('ai-try-tried-text')).toHaveText(CLEANED);
    // The fake provider reports no cost, so it is estimated from the catalog's prices: a dollar amount on each side.
    // en formats it «$0.48», ar «0.48 US$».
    const dollars = /\$\d|\d\s?US\$/;
    await expect(current.getByTestId('ai-try-current-facts')).toContainText(dollars);
    await expect(tried.getByTestId('ai-try-tried-facts')).toContainText(dollars);
  });

  await test.step('the part passes axe in both directions', async () => {
    const { violations } = await new AxeBuilder({ page })
      .include('[data-testid="ai-try"]')
      .withTags(WCAG)
      .analyze();
    expect(violations.map(({ id, nodes }) => `${id}: ${String(nodes.length)}`)).toEqual([]);
  });
});
