// SPDX-License-Identifier: AGPL-3.0-only
// The variables of infra/compose/docker-compose.yml: Coolify sets them on the resource of each environment. `pnpm
// env:example` writes infra/compose/.env.example from this schema; its examples are the values of local development,
// which match infra/postgres/dev-init.sql. A test checks that the Compose files use exactly these variables.
import { LOG_LEVELS } from '@dawwen/observability';
import { z } from 'zod';

/** A value only Coolify and the owner's password manager hold (02-architecture §8.4). */
const secret = (description: string, example: string) =>
  z.string().min(1).meta({ description, example, secret: true });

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

type Meta = { secret?: boolean; generated?: boolean } | undefined;

const namesWhere = (flag: 'secret' | 'generated') =>
  Object.entries(composeEnvSchema.shape)
    .filter(([, schema]) => (schema.meta() as Meta)?.[flag] === true)
    .map(([name]) => name);

/** Variables that hold a secret: set in Coolify, never written to the repository or a log. */
export const SECRET_VARIABLES = namesWhere('secret');

/** Variables that `pnpm compose:env` derives from files of the repository. */
export const GENERATED_VARIABLES = namesWhere('generated');
