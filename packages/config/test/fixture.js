// SPDX-License-Identifier: AGPL-3.0-only
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

/** Workspace packages of the fixture, with the same markers as the real ones. */
const UNITS = {
  'apps/api': {},
  'apps/worker': {},
  'apps/mobile': {},
  'apps/sandbox': {},
  'packages/core': {},
  'packages/i18n': {},
  'packages/ui': {},
  'packages/db': { serverOnly: true },
  'packages/ai': { serverOnly: true },
  'packages/api-client': {},
  'packages/testing': {},
  'packages/sync': { clientEntries: ['client'] },
  'packages/agent-tools': { clientEntries: ['schema'] },
};

/**
 * Creates a miniature Dawwen workspace on disk.
 *
 * @param {Record<string, string>} files Path to source text.
 */
export function createWorkspace(files = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'boundaries-')));
  mkdirSync(join(root, 'node_modules/@dawwen'), { recursive: true });
  for (const [id, dawwen] of Object.entries(UNITS)) {
    const name = id.split('/')[1] ?? '';
    write(
      `${id}/package.json`,
      JSON.stringify({
        name: `@dawwen/${name}`,
        type: 'module',
        dawwen,
        exports: {
          '.': { '@dawwen/source': './src/index.ts' },
          './*': { '@dawwen/source': './src/*/index.ts' },
        },
      }),
    );
    write(`${id}/src/index.ts`, 'export const here = 1;\n');
    symlinkSync(join(root, id), join(root, 'node_modules/@dawwen', name), 'junction');
  }
  for (const [path, text] of Object.entries(files)) write(path, text);

  /** @param {string} path @param {string} text */
  function write(path, text) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }

  return { root, remove: () => rmSync(root, { recursive: true, force: true }) };
}
