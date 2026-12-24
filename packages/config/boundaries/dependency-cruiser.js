// SPDX-License-Identifier: AGPL-3.0-only
import { isClientCode, isServerCode, loadUnits, TEST_FILE } from './policy.js';

/**
 * Whole-graph checks that a per-file lint rule cannot do: cycles, and server code that client code
 * reaches through other modules. Direct imports are reported by the ESLint rule.
 *
 * Workspace packages resolve to their TypeScript source through the "@dawwen/source" export
 * condition, so this runs without building first.
 *
 * @param {{ rootDir: string }} options
 * @returns {import('dependency-cruiser').IConfiguration}
 */
export function dependencyCruiser({ rootDir }) {
  const units = loadUnits(rootDir);
  const client = units.flatMap((unit) => [
    ...(isClientCode({ unit, entry: '' }) ? [`^${unit.id}/`] : []),
    ...unit.clientEntries.map((entry) => `^${unit.id}/src/${entry}/`),
  ]);
  const server = units
    .filter((unit) => isServerCode({ unit, entry: '' }))
    .map((unit) =>
      unit.clientEntries.length > 0
        ? `^${unit.id}/src/(?!(?:${unit.clientEntries.join('|')})/)`
        : `^${unit.id}/`,
    );

  return {
    forbidden: [
      {
        name: 'no-circular',
        comment: 'Rule 6: no dependency cycles.',
        severity: 'error',
        from: {},
        to: { circular: true },
      },
      {
        name: 'no-import-of-apps',
        comment: 'Rule 6: apps never import other apps, and packages never import apps.',
        severity: 'error',
        from: { path: '^(apps|packages|tools)/([^/]+)/' },
        to: { path: '^apps/', pathNot: '^$1/$2/' },
      },
      ...(client.length > 0 && server.length > 0
        ? [
            {
              name: 'client-reaches-server',
              comment: 'Rule 3: server-only code must not be reachable from client code.',
              severity: /** @type {const} */ ('error'),
              // Tests may use @dawwen/testing, which reaches server code. ESLint still checks their imports.
              from: { path: client, pathNot: TEST_FILE.source },
              to: { path: server, reachable: true },
            },
          ]
        : []),
    ],
    options: {
      baseDir: rootDir,
      doNotFollow: { path: 'node_modules' },
      // `public/@powersync`: PowerSync's built worker, copied in by the build of the web app.
      exclude: {
        path: '^[^/]+/[^/]+/(dist|build|coverage|\\.expo|\\.turbo|src-tauri|public/@powersync)/',
      },
      tsPreCompilationDeps: true,
      enhancedResolveOptions: {
        exportsFields: ['exports'],
        conditionNames: ['@dawwen/source', 'import', 'require', 'node', 'default', 'types'],
        extensions: ['.ts', '.tsx', '.js', '.mjs', '.cjs', '.json'],
      },
    },
  };
}
