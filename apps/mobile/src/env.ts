// SPDX-License-Identifier: AGPL-3.0-only
import { PSEUDO_LOCALES } from '@dawwen/i18n';
import { z } from 'zod';

const LOCAL_API = 'http://localhost:8080';

/**
 * Read by app.config.ts when the app is built. Only EXPO_PUBLIC_ variables reach the bundle, and
 * they are public: never put a secret here.
 */
export const envSchema = z
  .object({
    APP_VARIANT: z.enum(['development', 'preview', 'production']).default('development').meta({
      description: 'Which installable variant to build.',
    }),
    EXPO_PUBLIC_API_URL: z
      .url({ protocol: /^https?$/ })
      .default(LOCAL_API)
      .meta({
        description: 'Base URL of the API. Required, with https, for preview and production.',
      }),
    EXPO_PUBLIC_PSEUDO_LOCALE: z.enum(PSEUDO_LOCALES).optional().meta({
      description:
        'Development only. en-XA: long accented text. ar-XB: English from right to left.',
    }),
  })
  .refine(
    (env) => env.APP_VARIANT === 'development' || env.EXPO_PUBLIC_API_URL.startsWith('https://'),
    { path: ['EXPO_PUBLIC_API_URL'], message: 'must be an https URL outside development' },
  );

export type Env = z.infer<typeof envSchema>;
