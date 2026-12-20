// SPDX-License-Identifier: AGPL-3.0-only
import { join } from 'node:path';
import { ESLint, Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { expect, test } from 'vitest';
import { dawwen } from '../eslint/index.js';
import { logicalStyles } from '../eslint/logical-styles.js';

/** @param {string} code */
const lint = (code) =>
  new Linter()
    .verify(
      code,
      [
        {
          files: ['**/*.tsx'],
          languageOptions: { parser: /** @type {any} */ (tseslint.parser) },
          plugins: { dawwen: { rules: { 'logical-styles': logicalStyles } } },
          rules: { 'dawwen/logical-styles': 'error' },
        },
      ],
      { filename: 'a.tsx' },
    )
    .map(({ message }) => message);

test.each([
  ['{ left: 0 }', 'start'],
  ['{ right: 0 }', 'end'],
  ["{ 'marginLeft': 8 }", 'marginStart'],
  ['{ paddingRight: 8 }', 'paddingEnd'],
  ['{ borderLeftWidth: 1 }', 'borderStartWidth'],
  ['{ borderRightColor: c }', 'borderEndColor'],
  ['{ borderTopLeftRadius: 4 }', 'borderTopStartRadius'],
  ['{ borderBottomRightRadius: 4 }', 'borderBottomEndRadius'],
])('%s should be %s', (style, logical) => {
  for (const code of [`StyleSheet.create({ a: ${style} })`, `<View style={[b, ${style}]} />`]) {
    expect(lint(code)).toEqual([expect.stringContaining(`Use "${logical}"`)]);
  }
});

test('a style outside StyleSheet is known by its position', () => {
  expect(lint("const a = { position: 'absolute', left: 0 };")).toHaveLength(1);
});

test.each([
  "{ textAlign: 'left' }",
  "{ textAlign: rtl ? 'right' : 'center' }",
  "{ textAlign: 'right' as const }",
  "{ textAlign: rtl && 'right' }",
])('%s stays on the same side', (style) => {
  expect(lint(`const a = ${style};`)).toEqual([expect.stringContaining('sideOf()')]);
});

test.each([
  "const a = { start: 0, marginEnd: 8, textAlign: 'center', borderTopWidth: 1 };",
  "const a = { textAlign: sideOf('end', direction) };",
  'const { left, right } = useSafeAreaInsets();',
  'const a = { paddingStart: insets.left };',
  'const a = { [left]: 1, marginLeftover: 1, copyright: 1 };',
  'interface Box { left: number }',
  '<Button hitSlop={{ left: 8, right: 8 }} />',
  'list.scrollTo({ left: 0 });',
  'const box = { left, right, ...rest, 1: 2 };',
])('fine: %s', (code) => {
  expect(lint(code)).toEqual([]);
});

test('the app and the design system use it, and cannot read the direction of the phone', async () => {
  const rootDir = join(import.meta.dirname, '../../..');
  const eslint = new ESLint({
    cwd: rootDir,
    overrideConfigFile: true,
    overrideConfig: dawwen({ rootDir }),
  });
  /** @param {string} file */
  const rulesOf = async (file) =>
    /** @type {{ rules: Record<string, unknown> }} */ (
      await eslint.calculateConfigForFile(join(rootDir, file))
    ).rules;
  for (const file of [
    'apps/mobile/app/index.tsx',
    'apps/mobile/src/theme.tsx',
    'packages/ui/src/button.ts',
  ]) {
    const rules = await rulesOf(file);
    expect(rules).toHaveProperty(['dawwen/logical-styles']);
    expect(JSON.stringify(rules['no-restricted-imports'])).toContain('I18nManager');
  }
  for (const file of ['apps/mobile/test/home.test.tsx', 'packages/ui/src/button.test.tsx']) {
    expect(await rulesOf(file)).not.toHaveProperty(['dawwen/logical-styles']);
  }
});
