// SPDX-License-Identifier: AGPL-3.0-only
// The variables of infra/compose/docker-compose.yml: Coolify sets them on the resource of each environment. `pnpm
// env:example` writes infra/compose/.env.example from this schema; its examples are the values of local development,
// which match infra/postgres/dev-init.sql. A test checks that the Compose files use exactly these variables.
import { localeSchema } from '@dawwen/core';
import { LOG_LEVELS } from '@dawwen/observability';
import { z } from 'zod';
import { flagsOf } from './env-schema.ts';

/** A value only Coolify and the owner's password manager hold (02-architecture §8.4). */
const secret = (description: string, example: string) =>
  z.string().min(1).meta({ description, example, secret: true });

/** A secret that a service can start without. The meta is on the optional schema itself. */
const optionalSecret = (description: string, example: string) =>
  z.string().min(1).optional().meta({ description, example, secret: true });

/** Written by `pnpm compose:env` from files of the repository, never by hand. */
const generated = (description: string) =>
  z.string().min(1).meta({ description, example: 'run-pnpm-compose-env', generated: true });

/** Digits only: coercion would also accept "0x10" and "1e3". */
const oldestBuild = (app: string) =>
  z
    .string()
    .regex(/^\d{1,9}$/)
    .default('0')
    .meta({ description: `Oldest build of the ${app} that may sync. Raise it only on purpose.` });

export const composeEnvSchema = z.object({
  DAWWEN_IMAGE_TAG: z
    .string()
    .regex(/^[0-9a-f]{7,40}$/)
    .meta({
      description: 'Commit whose images run. The deploy sets it (02-architecture §8.5).',
      example: '0000000',
    }),
  DAWWEN_DATA_ROOT: z
    .string()
    .regex(/^\/[\w./-]+$/)
    .meta({
      description:
        'Directory on the host of the encrypted data volume, /srv/dawwen/<env> (02-architecture §9.1). Depends on the host.',
      example: '/srv/dawwen/dev',
    }),
  ENVIRONMENT: z.enum(['development', 'staging', 'production']).meta({
    description: 'Where this runs. Labels traces and metrics.',
    example: 'development',
  }),
  LOG_LEVEL: z
    .enum(LOG_LEVELS)
    .default('info')
    .meta({ description: 'Least important log lines to write.' }),
  OTLP_ENDPOINT: z
    .url({ protocol: /^https?$/ })
    .optional()
    .meta({
      description:
        'Address of the OpenTelemetry collector (T0.8-04). Empty: traces and metrics are not sent.',
    }),
  AI_FAKE: z.enum(['0', '1']).default('0').meta({
    description: 'Use deterministic fake AI providers: no network, no cost. Never in production.',
  }),
  MIN_CLIENT_BUILD_IOS: oldestBuild('iOS app'),
  MIN_CLIENT_BUILD_ANDROID: oldestBuild('Android app'),
  MIN_CLIENT_BUILD_WEB: oldestBuild('web app'),
  MIN_CLIENT_BUILD_DESKTOP: oldestBuild('desktop app'),
  WELL_KNOWN_APPLE_APP_IDS: z
    .string()
    .regex(/^[A-Z0-9]{10}\.[\w.-]+(,[A-Z0-9]{10}\.[\w.-]+)*$/)
    .optional()
    .meta({
      description:
        'Apps of apple-app-site-association (passkeys and links, D-014): comma-separated <Team ID>.<bundle id> from the Apple Developer account. Empty: a placeholder.',
    }),
  WELL_KNOWN_ANDROID_PACKAGE: z
    .string()
    .regex(/^[a-z][\w]*(\.[a-z][\w]*)+$/)
    .optional()
    .meta({
      description: 'Package name in assetlinks.json (D-014). Empty: com.toctive.dawwen.',
    }),
  WELL_KNOWN_ANDROID_CERT_SHA256: z
    .string()
    .regex(/^[0-9A-F]{2}(:[0-9A-F]{2}){31}(,[0-9A-F]{2}(:[0-9A-F]{2}){31})*$/)
    .optional()
    .meta({
      description:
        'Comma-separated SHA-256 fingerprints of the Android signing certificates (Play app signing and upload key) in assetlinks.json. Empty: a placeholder.',
    }),
  WEB_ORIGIN: z.url({ protocol: /^https?$/ }).meta({
    description:
      'Origin of the web app: the only one that may use the refresh cookie (api); alerts link to it (worker). The resource sets it.',
    example: 'http://localhost:8081',
  }),
  WEBAUTHN_RP_ID: z
    .string()
    .regex(/^(localhost|([a-z\d]([a-z\d-]*[a-z\d])?\.)+[a-z]{2,})$/)
    .optional()
    .meta({
      description:
        'Relying party id of passkeys: the host of WEB_ORIGIN or a parent domain of it (D-014). Empty: the host of WEB_ORIGIN.',
    }),
  DAWWEN_SIGNUP_MODE: z.enum(['closed', 'invite', 'open']).default('closed').meta({
    description:
      'Who may create an account by email (docs/ops/owner-bootstrap.md). The API refuses to start in production with any other value than closed.',
  }),
  JWT_SIGNING_KID: z
    .string()
    .regex(/^\d{6}-[0-9a-f]{8}$/)
    .meta({
      description:
        'Id of the signing key: <YYYYMM>-<first 8 hex of its JWK thumbprint> (02-architecture §8.4). Set with the key.',
      example: '000000-00000000',
    }),
  JWT_PUBLIC_KEYS: z.string().startsWith('[').meta({
    description:
      'JSON array of the public JWKs (with kid) that tokens may be signed with: the current key and, during a rotation, the old one (02-architecture §8.4). Public, but set in Coolify with the key.',
    example: '[{"kty":"RSA","kid":"000000-00000000","n":"AA","e":"AQAB"}]',
  }),
  JWT_MIN_IAT: z.iso.datetime({ offset: true }).optional().meta({
    description:
      'Tokens issued before this moment are refused. Set it to now only in an emergency rotation (02-architecture §8.4).',
  }),
  ALERT_LOCALE: localeSchema
    .default('ar')
    .meta({ description: 'Language of the alerts to the operator.' }),
  POSTGRES_PASSWORD: secret('Password of the postgres superuser.', 'postgres'),
  DB_OWNER_PASSWORD: secret(
    'Password of dawwen_owner, which only the migrate service uses.',
    'dawwen_owner',
  ),
  DB_APP_PASSWORD: secret(
    'Password of dawwen_app, the role of the API and the worker.',
    'dawwen_app',
  ),
  DB_AUTH_PASSWORD: secret(
    'Password of dawwen_auth, the role of sign-in (02-architecture §2.1.1).',
    'dawwen_auth',
  ),
  DB_OPS_PASSWORD: secret('Password of dawwen_ops, the role of nightly jobs.', 'dawwen_ops'),
  JWT_SIGNING_KEY_PEM: secret(
    'PKCS#8 PEM of the RSA key that signs access and sync tokens, on one line with \\n (02-architecture §8.4). The api only.',
    'make-one-as-docs-ops-secrets-md-says',
  ),
  AUTH_HASH_KEY: secret(
    'Base64 key, 32 bytes or more, of the hashes of emails and addresses in the security trail. The admin CLI needs the same.',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
  ),
  DAWWEN_MASTER_KEY: optionalSecret(
    'Master keys of the stored secrets, <version>:<32 bytes in base64>,… (docs/secrets.md). The api only; optional until it is set: without it speech-provider keys can be neither stored nor tested.',
    '1:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
  ),
  OPENROUTER_API_KEY: optionalSecret(
    'OpenRouter key of the api for "Try this model" in Settings (F0.9). Optional until it is set: without it, and without AI_FAKE, a try answers 503.',
    'sk-or-placeholder',
  ),
  RESEND_API_KEY: secret(
    'Resend key for the sign-in mails (api) and the alert mails (worker).',
    're_placeholder',
  ),
  ALERT_EMAIL: secret(
    'The operator: receives the security alerts of the system tenant and of synthetic tenants. Personal data, so only in Coolify.',
    'operator@example.com',
  ),
  OPENROUTER_MANAGEMENT_KEY: z
    .string()
    .regex(/^sk-or-[\w-]+$/)
    .optional()
    .meta({
      description:
        "OpenRouter management key for the worker's daily cost reconciliation with the account's activity (F0.8, T0.8-08); it reads activity and never calls a model. Empty: the reconciliation is skipped.",
      secret: true,
    }),
  OPENROUTER_KEY_HASH: z
    .string()
    .regex(/^[\da-f]{64}$/)
    .optional()
    .meta({
      description:
        "SHA-256 of the main OpenRouter key, from OpenRouter's keys API: the reconciliation compares it with the real tenants' spend. Empty: not compared.",
    }),
  OPENROUTER_OPS_KEY_HASH: z
    .string()
    .regex(/^[\da-f]{64}$/)
    .optional()
    .meta({
      description:
        'SHA-256 of the ops key (D-084): compared with the spend of the synthetic tenants. Empty: not compared.',
    }),
  POWERSYNC_DB_PASSWORD: secret(
    'Password of powersync_repl, which reads the changes.',
    'powersync_repl',
  ),
  POWERSYNC_STORAGE_DB_PASSWORD: secret(
    'Password of powersync_storage, the owner of the PowerSync storage database.',
    'powersync_storage',
  ),
  POWERSYNC_ADMIN_TOKEN: secret('Token of the PowerSync admin API.', 'dev-powersync-admin'),
  POWERSYNC_CONFIG_B64: generated('infra/powersync/service.yaml in base64.'),
  POWERSYNC_SYNC_CONFIG_B64: generated('infra/powersync/sync.yaml in base64.'),
  EGRESS_SQUID_CONFIG_B64: generated('infra/egress/squid.conf in base64.'),
  EGRESS_ALLOWLIST_B64: generated('infra/egress/allowlist.txt in base64.'),
  GARAGE_RPC_SECRET: secret(
    'Shared secret of the object store nodes: 64 hex digits.',
    '0000000000000000000000000000000000000000000000000000000000000000',
  ),
  GARAGE_ADMIN_TOKEN: secret('Token of the object store admin API.', 'dev-garage-admin'),
  GARAGE_METRICS_TOKEN: secret('Token of the object store metrics.', 'dev-garage-metrics'),
});

const namesWhere = (flag: 'secret' | 'generated') =>
  Object.entries(composeEnvSchema.shape)
    .filter(([, schema]) => flagsOf(schema)[flag] === true)
    .map(([name]) => name);

/** Variables that hold a secret: set in Coolify, never written to the repository or a log. */
export const SECRET_VARIABLES = namesWhere('secret');

/** Variables that `pnpm compose:env` derives from files of the repository. */
export const GENERATED_VARIABLES = namesWhere('generated');
