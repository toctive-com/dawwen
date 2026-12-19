// SPDX-License-Identifier: AGPL-3.0-only
// Downloads gitleaks on the first run.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, onTestFinished, test } from 'vitest';
import { scan } from './gitleaks.ts';

/** Built at run time, so that this file itself contains nothing that looks like a secret. */
const fake = (alphabet: string, length: number) =>
  Array.from({ length }, (_, i) => alphabet[(i * 7 + 3) % alphabet.length]).join('');

async function scanStaged(content: string): Promise<number> {
  const repository = mkdtempSync(join(tmpdir(), 'gitleaks-'));
  onTestFinished(() => {
    rmSync(repository, { recursive: true, force: true });
  });
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repository, stdio: 'pipe' });
  git('init');
  writeFileSync(join(repository, 'config.ts'), content);
  git('add', '.');
  return scan(repository, { staged: true });
}

test.each([
  ['OpenRouter', `sk-or-v1-${fake('0123456789abcdef', 64)}`],
  ['Coolify', `12|${fake('abcdefghijkLMNOPQRSTuvwxyz0123456789', 48)}`],
  ['GitHub', `ghp_${fake('abcdefghijkLMNOPQRSTuvwxyz0123456789', 36)}`],
])('blocks a staged %s token', { timeout: 150_000 }, async (_name, token) => {
  expect(await scanStaged(`export const token = '${token}';\n`)).toBe(1);
});

test('passes ordinary code', { timeout: 150_000 }, async () => {
  expect(await scanStaged("export const title = 'مطعم زايد';\n")).toBe(0);
});
