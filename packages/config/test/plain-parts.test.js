// SPDX-License-Identifier: AGPL-3.0-only
import { join } from 'node:path';
import { ESLint } from 'eslint';
import { expect, test } from 'vitest';
import { dawwen } from '../eslint/index.js';

const rootDir = join(import.meta.dirname, '../../..');
const eslint = new ESLint({
  cwd: rootDir,
  overrideConfigFile: true,
  overrideConfig: dawwen({ rootDir }),
});

/** @param {string} file @param {string} name */
async function refuses(file, name) {
  const { rules } = /** @type {{ rules: Record<string, any> }} */ (
    await eslint.calculateConfigForFile(join(rootDir, file))
  );
  const [, ...paths] = rules['no-restricted-imports'] ?? [];
  return paths.some((/** @type {any} */ path) => path.importNames.includes(name));
}

test.each([
  ['apps/mobile/app/index.tsx', 'Pressable', true],
  ['apps/mobile/src/today/card.tsx', 'Text', true],
  ['apps/mobile/src/today/card.tsx', 'I18nManager', true],
  ['apps/mobile/src/today/card.tsx', 'View', false],
  ['apps/mobile/app/dev/tokens.tsx', 'Pressable', false],
  ['apps/mobile/app/dev/tokens.tsx', 'I18nManager', true],
  ['packages/ui/src/components/button.tsx', 'Pressable', false],
  ['packages/ui/src/components/button.tsx', 'I18nManager', true],
])('%s: %s of React Native is refused: %s', async (file, name, isRefused) => {
  expect(await refuses(file, name)).toBe(isRefused);
});
