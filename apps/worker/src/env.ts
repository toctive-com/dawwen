// SPDX-License-Identifier: AGPL-3.0-only
import { localeSchema } from '@dawwen/core';
import { LOG_LEVELS } from '@dawwen/observability';
import { z } from 'zod';

export const envSchema = z.object({
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }).meta({
    description: 'Postgres connection string of the application role.',
    example: 'postgres://dawwen_app:dawwen_app@localhost:54329/dawwen',
  }),
  OPS_DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }).meta({
    description: 'Postgres connection string of the role for retention and other nightly jobs.',
    example: 'postgres://dawwen_ops:dawwen_ops@localhost:54329/dawwen',
  }),
  MEDIA_SPOOL_DIR: z.string().startsWith('/').default('/spool').meta({
    description:
      'The file spool shared with the sandbox containers: `short/` and `long/`, each with `in/` and `out/`.',
  }),
  AI_FAKE: z.stringbool().default(false).meta({
    description: 'Use deterministic fake AI providers: no network, no cost.',
    example: '1',
  }),
  RESEND_API_KEY: z
    .string()
    .regex(/^re_\w+$/)
    .optional()
    .meta({
      description:
        'Secret. Resend key for the alert mails. Empty in development: mails are printed in the terminal.',
    }),
  MAIL_FROM: z
    .string()
    .default('Dawwen <alerts@dawwen.toctive.com>')
    .meta({ description: 'Sender of the alert mails.' }),
  OPENROUTER_MANAGEMENT_KEY: z
    .string()
    .regex(/^sk-or-[\w-]+$/)
    .optional()
    .meta({
      description:
        "Secret. An OpenRouter management key, only to read the account's activity for the daily cost reconciliation (F0.8). Empty: the reconciliation is skipped.",
    }),
  OPENROUTER_KEY_HASH: z
    .string()
    .regex(/^[\da-f]{64}$/)
    .optional()
    .meta({
      description:
        "SHA-256 of the main OpenRouter key as OpenRouter's keys API gives it: the reconciliation compares the real tenants' spend with this key's activity. Empty: not compared.",
    }),
  OPENROUTER_OPS_KEY_HASH: z
    .string()
    .regex(/^[\da-f]{64}$/)
    .optional()
    .meta({
      description:
        'SHA-256 of the ops key (D-084): compared with the spend of the synthetic tenants. Empty: not compared.',
    }),
  ALERT_EMAIL: z.email().optional().meta({
    description:
      'The operator: receives the security alerts of the system tenant and of synthetic tenants. Empty: they are only logged.',
    example: 'operator@example.com',
  }),
  ALERT_LOCALE: localeSchema
    .default('ar')
    .meta({ description: 'Language of the alerts to the operator: ar or en.' }),
  ALERT_RULES_DIR: z.string().startsWith('/').optional().meta({
    description:
      'Folder with security.yaml (infra/alerts). Empty: the folder of the repository. The image sets /app/alerts.',
  }),
  WEB_ORIGIN: z
    .url({ protocol: /^https?$/ })
    .transform((url) => new URL(url).origin)
    .default('http://localhost:8081')
    .meta({ description: 'Origin of the web app: alerts link to its devices screen.' }),
  RUNBOOK_BASE_URL: z
    .url({ protocol: /^https$/ })
    .default('https://github.com/toctive-com/dawwen/blob/main/')
    .meta({ description: 'Where the runbooks of docs/ops are read; alerts link to them.' }),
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
});

export type Env = z.infer<typeof envSchema>;
