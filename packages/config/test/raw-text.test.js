// SPDX-License-Identifier: AGPL-3.0-only
import { join } from 'node:path';
import { ESLint, Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { expect, test } from 'vitest';
import { dawwen } from '../eslint/index.js';
import { rawText } from '../eslint/raw-text.js';

/** @param {string} jsx */
const lint = (jsx) =>
  new Linter().verify(
    `const a = ${jsx};`,
    [
      {
        files: ['**/*.tsx'],
        languageOptions: { parser: /** @type {any} */ (tseslint.parser) },
        plugins: { dawwen: { rules: { 'raw-text': rawText } } },
        rules: { 'dawwen/raw-text': 'error' },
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
  "<Text>{'Total: ' + n}</Text>",
  "<Text>{a ? b : c ? 'b' : d}</Text>",
  "<Text>{[a, 'Done']}</Text>",
  '<Text children="Save" />',
  "<Stack.Screen options={{ title: 'Home' }} />",
  "<Button onPress={() => Alert.alert('Error')} />",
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
  "<Text>{kind === 'task' && t('a.b')}</Text>",
])('fine: %s', (jsx) => {
  expect(lint(jsx)).toEqual([]);
});

test('applies to the code of the app and the design system, not to tests', async () => {
  const rootDir = join(import.meta.dirname, '../../..');
  const eslint = new ESLint({
    cwd: rootDir,
    overrideConfigFile: true,
    overrideConfig: dawwen({ rootDir }),
  });
  /** @param {string} file */
  const isOn = async (file) =>
    'dawwen/raw-text' in
    /** @type {{ rules: object }} */ (await eslint.calculateConfigForFile(join(rootDir, file)))
      .rules;
  expect(await isOn('apps/mobile/app/(tabs)/today.tsx')).toBe(true);
  expect(await isOn('apps/mobile/src/i18n.tsx')).toBe(true);
  expect(await isOn('packages/ui/src/button.tsx')).toBe(true);
  expect(await isOn('packages/ui/src/button.test.tsx')).toBe(false);
  expect(await isOn('apps/mobile/test/home.test.tsx')).toBe(false);
});
