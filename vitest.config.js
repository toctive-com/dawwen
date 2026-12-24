// SPDX-License-Identifier: AGPL-3.0-only
// One run over every Vitest package, for coverage. Turborepo runs the packages one by one instead.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig } from 'vitest/config';

const root = import.meta.dirname;
const projects = ['apps', 'packages', 'tools'].flatMap((kind) =>
  readdirSync(join(root, kind))
    .map((dir) => join(root, kind, dir))
    .filter((dir) => {
      const manifest = join(dir, 'package.json');
      if (!existsSync(manifest)) return false;
      // Only apps/mobile uses another runner; its coverage runs separately.
      const { test } = JSON.parse(readFileSync(manifest, 'utf8')).scripts ?? {};
      return test !== undefined && test !== 'jest';
    }),
);

export default defineConfig({
  test: {
    projects: projects.map((dir) => ({
      // A package can have settings of its own.
      extends: existsSync(join(dir, 'vitest.config.js')) ? join(dir, 'vitest.config.js') : true,
      root: dir,
      test: {
        name: dir.slice(root.length + 1),
        exclude: ['**/node_modules/**', '**/dist/**', '**/*.integration.test.ts'],
      },
    })),
    coverage: {
      provider: 'v8',
      include: [
        '{apps,packages,tools}/*/src/**/*.{ts,tsx}',
        'packages/config/**/*.js',
        'tools/scripts/*.ts',
      ],
      exclude: [
        '**/*.test.*',
        '**/test/**',
        'apps/mobile/**',
        // Entry points, and helpers that need Docker or a download: covered by running them and by integration tests.
        'apps/*/src/main.ts',
        'apps/api/src/migrate.ts',
        'apps/api/src/write-openapi.ts',
        'apps/api/src/*/testing/**',
        'packages/testing/src/postgres/**',
        'tools/scripts/gitleaks.ts',
        'tools/scripts/images.ts',
        // Only a real Postgres can test these; the integration tests do.
        'packages/db/src/{access,database,listen,migrate,seed}.ts',
        'packages/db/src/{commands,lint}/**',
        'packages/db/src/secrets/store.ts',
        'packages/sync/src/server/apply.ts',
        'packages/ai/src/catalog/{cache,store}.ts',
        'packages/ai/src/usage/store.ts',
        'apps/api/src/auth/{alerts,audit,magic-link,magic-link.controller,sessions,session.controller,session.guard}.ts',
        'apps/worker/src/alerts/security-alerts.ts',
      ],
      reporter: ['text-summary', 'lcov'],
      thresholds: {
        statements: 80,
        branches: 75,
        functions: 80,
        lines: 80,
        // Domain rules are pure, so there is no excuse for leaving them untested.
        'packages/core/src/**': { statements: 95, branches: 90, functions: 95, lines: 95 },
      },
    },
  },
});
