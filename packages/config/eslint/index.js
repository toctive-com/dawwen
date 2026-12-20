// SPDX-License-Identifier: AGPL-3.0-only
import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import { boundariesPlugin } from './boundaries.js';
import { logicalStyles } from './logical-styles.js';
import { rawText } from './raw-text.js';

/**
 * Flat config for the whole monorepo. Type-aware: each file uses its nearest tsconfig.json.
 *
 * @param {{ rootDir: string }} options
 */
export function dawwen({ rootDir }) {
  const boundaries = boundariesPlugin({ rootDir });
  const plugin = {
    ...boundaries,
    rules: {
      ...boundaries.rules,
      'logical-styles': logicalStyles,
      'raw-text': rawText,
    },
  };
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
      plugins: { dawwen: plugin },
      rules: { 'dawwen/boundaries': 'error' },
    },
    {
      files: ['apps/mobile/**/*.{ts,tsx}', 'packages/ui/**/*.{ts,tsx}'],
      extends: [reactHooks.configs.flat.recommended],
    },
    {
      files: ['apps/mobile/{app,src}/**/*.{ts,tsx}', 'packages/ui/src/**/*.{ts,tsx}'],
      rules: {
        'no-restricted-imports': [
          'error',
          {
            name: 'react-native',
            importNames: ['I18nManager'],
            message:
              'It has the direction of the phone. Use useDirection() of packages/ui (docs/spikes/RTL.md).',
          },
        ],
      },
    },
    {
      files: ['apps/mobile/{app,src}/**/*.{ts,tsx}', 'packages/ui/src/**/*.{ts,tsx}'],
      ignores: ['**/*.test.{ts,tsx}'],
      plugins: { dawwen: plugin },
      rules: { 'dawwen/logical-styles': 'error' },
    },
    {
      files: ['apps/mobile/{app,src}/**/*.tsx', 'packages/ui/src/**/*.tsx'],
      ignores: ['**/*.test.tsx'],
      plugins: { dawwen: plugin },
      rules: { 'dawwen/raw-text': 'error' },
    },
  );
}
