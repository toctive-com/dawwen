// SPDX-License-Identifier: AGPL-3.0-only
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  // Built first: drizzle-kit cannot resolve the ".js" imports of the sources.
  schema: './dist/schema/index.js',
  out: './migrations',
});
