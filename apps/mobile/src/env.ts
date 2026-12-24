// SPDX-License-Identifier: AGPL-3.0-only
import { PSEUDO_LOCALES } from '@dawwen/i18n';
import { z } from 'zod';

const LOCAL_API = 'http://localhost:8080';
/** PowerSync of `pnpm dev` (infra/compose/compose.dev.yml). */
const LOCAL_SYNC = 'http://localhost:8180';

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
    EXPO_PUBLIC_POWERSYNC_URL: z
      .url({ protocol: /^https?$/ })
      .default(LOCAL_SYNC)
      .meta({
        description:
          'Where the app reaches PowerSync. Required, with https, for preview and production.',
      }),
    EXPO_PUBLIC_BUILD_NUMBER: z
      .string()
      .regex(/^(0|[1-9]\d{0,8})$/)
      .default('0')
      .meta({
        description:
          'Goes up with every release of a channel, also over the air. The server refuses one below MIN_CLIENT_BUILD_*.',
      }),
    EXPO_PUBLIC_PSEUDO_LOCALE: z.enum(PSEUDO_LOCALES).optional().meta({
      description:
        'Development only. en-XA: long accented text. ar-XB: English from right to left.',
    }),
  })
  .refine(
    (env) => env.APP_VARIANT === 'development' || env.EXPO_PUBLIC_API_URL.startsWith('https://'),
    { path: ['EXPO_PUBLIC_API_URL'], message: 'must be an https URL outside development' },
  )
  .refine(
    (env) =>
      env.APP_VARIANT === 'development' || env.EXPO_PUBLIC_POWERSYNC_URL.startsWith('https://'),
    { path: ['EXPO_PUBLIC_POWERSYNC_URL'], message: 'must be an https URL outside development' },
  );

export type Env = z.infer<typeof envSchema>;
