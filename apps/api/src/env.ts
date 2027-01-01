// SPDX-License-Identifier: AGPL-3.0-only
import type { OldestBuilds } from '@dawwen/core';
import { Keyring } from '@dawwen/db';
import { LOG_LEVELS } from '@dawwen/observability';
import { z } from 'zod';
import { signupModeSchema } from './auth/accounts.js';
import { publicJwkSchema } from './auth/keys.js';

/** Digits only: coercion would also accept "0x10" and "1e3". */
const oldestBuild = (app: string) =>
  z
    .string()
    .regex(/^\d{1,9}$/)
    .default('0')
    .transform(Number)
    .meta({ description: `Oldest build of the ${app} that may sync. Raise it only on purpose.` });

/** Without these, staging and production do not start. Development makes its own key and prints its mails. */
const NEEDED_OUTSIDE_DEVELOPMENT = [
  'AUTH_HASH_KEY',
  'JWT_SIGNING_KEY_PEM',
  'JWT_SIGNING_KID',
  'JWT_PUBLIC_KEYS',
  'RESEND_API_KEY',
] as const;

export const envSchema = z
  .object({
    HOST: z.string().default('0.0.0.0').meta({ description: 'Address to listen on.' }),
    // Digits only: coercion would also accept "0x10" and "1e3".
    PORT: z
      .string()
      .regex(/^\d+$/)
      .default('8080')
      .transform(Number)
      .pipe(z.int().min(1).max(65535))
      .meta({ description: 'Public HTTP port.' }),
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }).meta({
      description: 'Postgres connection string of the application role.',
      example: 'postgres://dawwen_app:dawwen_app@localhost:54329/dawwen',
    }),
    MIN_CLIENT_BUILD_IOS: oldestBuild('iOS app'),
    MIN_CLIENT_BUILD_ANDROID: oldestBuild('Android app'),
    MIN_CLIENT_BUILD_WEB: oldestBuild('web app'),
    MIN_CLIENT_BUILD_DESKTOP: oldestBuild('desktop app'),
    AI_FAKE: z.stringbool().default(false).meta({
      description: 'Use deterministic fake AI providers: no network, no cost.',
      example: '1',
    }),
    OPENROUTER_API_KEY: z
      .string()
      .regex(/^sk-or-[\w-]+$/)
      .optional()
      .meta({
        description:
          'Secret. OpenRouter key of "Try this model" in Settings. Empty: trying a model answers 503, unless AI_FAKE.',
      }),
    LOG_LEVEL: z
      .enum(LOG_LEVELS)
      .default('info')
      .meta({ description: 'Least important log lines to write.' }),
    ENVIRONMENT: z
      .enum(['development', 'staging', 'production'])
      .default('development')
      .meta({ description: 'Where this runs. Labels traces and metrics.' }),
    OTLP_ENDPOINT: z
      .url({ protocol: /^https?$/ })
      .optional()
      .meta({
        description:
          'Address of the OpenTelemetry collector. Empty: traces and metrics are not sent.',
      }),
    JWT_SIGNING_KEY_PEM: z
      .string()
      // One line is easier to store in some secret stores.
      .transform((pem) => pem.replaceAll(String.raw`\n`, '\n'))
      .pipe(z.string().regex(/^-----BEGIN PRIVATE KEY-----\n[^]+\n-----END PRIVATE KEY-----\s*$/))
      .optional()
      .meta({
        description:
          'Secret. PKCS#8 PEM of the RSA key that signs access and sync tokens. Empty in development: a new key at each start.',
      }),
    JWT_SIGNING_KID: z
      .string()
      .regex(/^\d{6}-[0-9a-f]{8}$/)
      .optional()
      .meta({
        description: 'Id of the signing key: <YYYYMM>-<first 8 hex of its JWK thumbprint>.',
      }),
    JWT_PUBLIC_KEYS: z
      .string()
      .transform((text, context) => {
        try {
          return JSON.parse(text) as unknown;
        } catch {
          context.addIssue({ code: 'custom', message: 'not JSON' });
          return z.NEVER;
        }
      })
      .pipe(z.array(publicJwkSchema).min(1))
      .optional()
      .meta({
        description:
          'JSON array of the public JWKs (with kid) that tokens may be signed with: the current key and, during a rotation, the old one.',
      }),
    JWT_MIN_IAT: z.iso
      .datetime({ offset: true })
      .transform((at) => new Date(at))
      .optional()
      .meta({
        description:
          'Tokens issued before this moment are refused. Set it to now in an emergency rotation (02-architecture §8.4).',
      }),
    RESEND_API_KEY: z
      .string()
      .regex(/^re_\w+$/)
      .optional()
      .meta({
        description:
          'Secret. Resend key for sending mail. Empty in development: mails are printed in the terminal.',
      }),
    AUTH_DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }).meta({
      description: 'Postgres connection string of the sign-in role.',
      example: 'postgres://dawwen_auth:dawwen_auth@localhost:54329/dawwen',
    }),
    WEB_ORIGIN: z
      .url({ protocol: /^https?$/ })
      .transform((url) => new URL(url).origin)
      .default('http://localhost:8081')
      .meta({
        description: 'Origin of the web app: the only one that may use the refresh cookie.',
      }),
    WEBAUTHN_RP_ID: z
      .string()
      .regex(/^(localhost|([a-z\d]([a-z\d-]*[a-z\d])?\.)+[a-z]{2,})$/)
      .optional()
      .meta({
        description:
          'Relying party id of passkeys: the host of WEB_ORIGIN or a parent domain of it. Production: dawwen.toctive.com (D-014); staging has its own. Empty: the host of WEB_ORIGIN.',
        example: 'localhost',
      }),
    AUTH_HASH_KEY: z
      .base64()
      .refine((text) => Buffer.from(text, 'base64').length >= 32, 'needs 32 bytes or more')
      .transform((text): Uint8Array => Buffer.from(text, 'base64'))
      .optional()
      .meta({
        description:
          'Secret. Base64 key (32 bytes or more) of the hashes of emails and addresses in the security trail. Empty in development: a new key at each start.',
      }),
    DAWWEN_SIGNUP_MODE: signupModeSchema.default('closed').meta({
      description:
        'Who may create an account by email: closed (nobody; the owner comes from admin:bootstrap), invite (with an invite of admin:invite) or open. Production is always closed.',
    }),
    DAWWEN_MASTER_KEY: z
      .string()
      .transform((text, context) => {
        try {
          return new Keyring(text);
        } catch {
          // Never the value in the message.
          context.addIssue({
            code: 'custom',
            message: 'not of the form <version>:<32 bytes in base64>,…',
          });
          return z.NEVER;
        }
      })
      .optional()
      .meta({
        description:
          'Secret. Master keys of the stored secrets, such as 1:<base64>,2:<base64> (docs/secrets.md). Empty: speech-provider keys can be neither stored nor tested.',
      }),
    MAIL_FROM: z
      .string()
      .default('Dawwen <signin@dawwen.toctive.com>')
      .meta({ description: 'Sender of the mails.' }),
  })
  .superRefine((env, context) => {
    // A browser refuses a passkey whose RP id is not the page's host or a parent domain of it.
    const host = new URL(env.WEB_ORIGIN).hostname;
    if (
      env.WEBAUTHN_RP_ID &&
      host !== env.WEBAUTHN_RP_ID &&
      !host.endsWith(`.${env.WEBAUTHN_RP_ID}`)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['WEBAUTHN_RP_ID'],
        message: `must be ${host} or a parent domain of it`,
      });
    }
    // Sign-up exists for SaaS later (F0.4). Until then production has one owner, and E9 relies on it.
    if (env.ENVIRONMENT === 'production' && env.DAWWEN_SIGNUP_MODE !== 'closed') {
      context.addIssue({
        code: 'custom',
        path: ['DAWWEN_SIGNUP_MODE'],
        message: 'must be closed in production',
      });
    }
    if (env.ENVIRONMENT === 'development') return;
    for (const name of NEEDED_OUTSIDE_DEVELOPMENT) {
      if (env[name] === undefined) {
        context.addIssue({ code: 'custom', path: [name], message: `needed in ${env.ENVIRONMENT}` });
      }
    }
  });

export type Env = z.infer<typeof envSchema>;

/** The one-shot `migrate` service of the same image (src/migrate.ts): it connects as `dawwen_owner`. */
export const migrateEnvSchema = z.object({
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }).meta({
    description: 'Postgres connection string of the owner role, which runs the migrations.',
  }),
  LOG_LEVEL: z
    .enum(LOG_LEVELS)
    .default('info')
    .meta({ description: 'Least important log lines to write.' }),
});

/** The relying party of passkeys (D-014): its id, and the origin that may use them. */
export const passkeyPartyOf = (env: Env): { rpId: string; origin: string } => ({
  rpId: env.WEBAUTHN_RP_ID ?? new URL(env.WEB_ORIGIN).hostname,
  origin: env.WEB_ORIGIN,
});

export const oldestBuildsOf = (env: Env): OldestBuilds => ({
  ios: env.MIN_CLIENT_BUILD_IOS,
  android: env.MIN_CLIENT_BUILD_ANDROID,
  web: env.MIN_CLIENT_BUILD_WEB,
  desktop: env.MIN_CLIENT_BUILD_DESKTOP,
});
