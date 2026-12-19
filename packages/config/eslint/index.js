// SPDX-License-Identifier: AGPL-3.0-only
import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import { boundariesPlugin } from './boundaries.js';

/**
 * Flat config for the whole monorepo. Type-aware: each file uses its nearest tsconfig.json.
 *
 * @param {{ rootDir: string }} options
 */
export function dawwen({ rootDir }) {
  return defineConfig(
    {
      ignores: [
        // Output folders at a package root only: a source folder may be called "build".
        '*/*/{dist,build,coverage,.expo,.turbo,src-tauri}/**',
        '**/*.gen.ts',
        '**/expo-env.d.ts',
        'docs/**',
      ],
    },
    js.configs.recommended,
    tseslint.configs.recommendedTypeChecked,
    {
      languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: rootDir } },
      linterOptions: { reportUnusedDisableDirectives: 'error' },
      rules: {
        eqeqeq: 'error',
        '@typescript-eslint/consistent-type-imports': [
          'error',
          { fixStyle: 'inline-type-imports' },
        ],
        '@typescript-eslint/no-unused-vars': [
          'error',
          { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
        ],
        '@typescript-eslint/switch-exhaustiveness-check': 'error',
      },
    },
    {
      files: ['**/*.js', '**/*.mjs', '**/*.cjs'],
      extends: [tseslint.configs.disableTypeChecked],
      languageOptions: { globals: globals.node },
    },
    {
      files: ['{apps,packages,tools}/**/*.{ts,tsx,js,mjs,cjs}'],
      plugins: { dawwen: boundariesPlugin({ rootDir }) },
      rules: { 'dawwen/boundaries': 'error' },
    },
    {
      files: ['apps/mobile/**/*.{ts,tsx}', 'packages/ui/**/*.{ts,tsx}'],
      extends: [reactHooks.configs.flat.recommended],
    },
    {
      files: ['apps/mobile/{app,src}/**/*.tsx', 'packages/ui/src/**/*.tsx'],
      ignores: ['**/*.test.tsx'],
      rules: { 'no-restricted-syntax': ['error', ...rawText()] },
    },
  );
}

/** Text that a user can see or hear must come from the catalogs. Symbols such as "·" may stay in the code. */
export function rawText() {
  const message = 'Put this text in packages/i18n/catalogs and use t().';
  const letters = '/\\p{L}/u';
  const props = '/^(title|label|placeholder|alt|aria-label|accessibility(Label|Hint|Value))$/';
  const places = [
    ['JSXElement > ', 'JSXFragment > '],
    [`JSXAttribute[name.name=${props}] > `],
  ].flat();
  return [
    `JSXText[value=${letters}]`,
    `JSXAttribute[name.name=${props}] > Literal[value=${letters}]`,
    ...places.flatMap((place) => [
      `${place}JSXExpressionContainer > Literal[value=${letters}]`,
      `${place}JSXExpressionContainer > TemplateLiteral > TemplateElement[value.cooked=${letters}]`,
      `${place}JSXExpressionContainer > :matches(ConditionalExpression, LogicalExpression) > Literal[value=${letters}]`,
    ]),
  ].map((selector) => ({ selector, message }));
}
