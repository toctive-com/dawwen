// SPDX-License-Identifier: AGPL-3.0-only
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { expect, test } from 'vitest';
import { rawText } from '../eslint/index.js';

/** @param {string} jsx */
const lint = (jsx) =>
  new Linter().verify(
    `const a = ${jsx};`,
    [
      {
        files: ['**/*.tsx'],
        languageOptions: { parser: /** @type {any} */ (tseslint.parser) },
        rules: { 'no-restricted-syntax': ['error', ...rawText()] },
      },
    ],
    { filename: 'a.tsx' },
  );

test.each([
  '<Text>Save</Text>',
  '<Text>حفظ</Text>',
  "<Text>{'Save'}</Text>",
  '<Text>{`Save ${n}`}</Text>',
  "<Text>{ok ? 'Yes' : 'No'}</Text>",
  "<Text>{bad && 'Failed'}</Text>",
  '<Button title="Save" />',
  "<Button accessibilityLabel={'Save'} />",
  "<Input placeholder={ok ? 'Yes' : t('a.b')} />",
  "<>{'Save'}</>",
])('raw text: %s', (jsx) => {
  expect(lint(jsx).map(({ message }) => message)).toContain(
    'Put this text in packages/i18n/catalogs and use t().',
  );
});

test.each([
  "<Text>{t('a.b')}</Text>",
  '<Text> · </Text>',
  '<Text>{n}</Text>',
  '<View testID="save" accessibilityRole="header" />',
  "<Button title={t('a.b')} style={ok ? 'big' : 'small'} />",
  "<Text>{list.join('x')}</Text>",
])('fine: %s', (jsx) => {
  expect(lint(jsx)).toEqual([]);
});
