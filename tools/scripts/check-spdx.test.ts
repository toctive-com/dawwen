// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { onTestFinished, test } from 'vitest';
import { findMissingHeaders, hasSpdxHeader, isSourceFile } from './check-spdx.ts';

const TAG = 'SPDX-License-Identifier: AGPL-3.0-only';

test('accepts the header in each comment style', () => {
  for (const header of [
    `// ${TAG}`,
    `/* ${TAG} */`,
    `/*\n * ${TAG}\n */`,
    `-- ${TAG}`,
    `# ${TAG}`,
  ]) {
    assert.equal(hasSpdxHeader(`${header}\ncode`), true, header);
  }
});

test('accepts a header after a shebang, with a BOM or CRLF line endings', () => {
  assert.equal(hasSpdxHeader(`#!/usr/bin/env node\n// ${TAG}\n`), true);
  assert.equal(hasSpdxHeader(`\uFEFF// ${TAG}\r\ncode\r\n`), true);
});

test('rejects missing, different, combined, late or non-comment headers', () => {
  for (const content of [
    '',
    'export const a = 1;',
    '// SPDX-License-Identifier: MIT',
    '// SPDX-License-Identifier: AGPL-3.0-or-later',
    `// ${TAG} OR MIT`,
    `const header = '${TAG}';`,
    `${'\n'.repeat(5)}// ${TAG}`,
  ]) {
    assert.equal(hasSpdxHeader(content), false, JSON.stringify(content));
  }
});

test('only treats code files as source files', () => {
  assert.equal(isSourceFile('apps/mobile/app/index.tsx'), true);
  assert.equal(isSourceFile('apps/desktop/src-tauri/src/main.rs'), true);
  assert.equal(isSourceFile('package.json'), false);
  assert.equal(isSourceFile('README.md'), false);
});

test('reports new and tracked offenders, and skips ignored and deleted files', () => {
  const root = mkdtempSync(join(tmpdir(), 'spdx-'));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, stdio: 'pipe' });

  git('init');
  writeFileSync(join(root, '.gitignore'), 'ignored.ts\n');
  writeFileSync(join(root, 'ignored.ts'), '');
  writeFileSync(join(root, 'good.ts'), `// ${TAG}\n`);
  writeFileSync(join(root, 'tracked ملف.ts'), '');
  writeFileSync(join(root, 'deleted.ts'), '');
  git('add', '.');
  rmSync(join(root, 'deleted.ts'));
  writeFileSync(join(root, 'new.ts'), '');

  const { checked, missing } = findMissingHeaders(root);
  assert.equal(checked, 3);
  assert.deepEqual(missing.sort(), ['new.ts', 'tracked ملف.ts']);
  assert.deepEqual(findMissingHeaders(root, ['good.ts', 'new.ts']).missing, ['new.ts']);
});
