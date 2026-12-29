// SPDX-License-Identifier: AGPL-3.0-only
// What `z.locales` and `z.core.locales` are in the web build (metro/first-route.ts): English only. Zod re-exports the
// messages of all its ~50 languages from one module, which brings 277 kB, a third of the Zod in the first route. The
// app shows its own messages, in its own languages (src/i18n), never Zod's, and nothing calls `z.config(z.locales.xx())`,
// so English, which Zod configures by itself, is the only one used.
export { default as en } from 'zod/v4/locales/en.js';
