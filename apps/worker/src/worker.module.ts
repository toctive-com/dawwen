// SPDX-License-Identifier: AGPL-3.0-only
import { createDatabase, type DatabaseOptions } from '@dawwen/db';
import { createConsoleMailer, createResendMailer, type Mailer } from '@dawwen/notify';
import type { Logger } from '@dawwen/observability';
import { type DynamicModule, Module } from '@nestjs/common';
import { type ActivitySource, type CatalogModel, createOpenRouterActivity } from '@dawwen/ai';
import { PgBoss } from 'pg-boss';
import { type AlertPushes, noAlertPushes } from './alerts/delivery.js';
import { loadSecurityRules } from './alerts/rules.js';
import { SecurityAlerts } from './alerts/security-alerts.js';
import { BossModule } from './boss.module.js';
import { BudgetReconcile } from './budget-reconcile.js';
import { CatalogSync } from './catalog-sync.js';
import { ConfirmationExpiry } from './confirmation-expiry.js';
import { type CostKeys, CostRollups } from './cost-rollups.js';
import type { Env } from './env.js';
import { NightlyJobs } from './nightly.js';
import { noDelivery, NudgeEvaluation, type NudgeSink } from './nudges/evaluate.js';
import { NudgeMaterializer } from './nudges/materialize.js';
import { TriggerRegistry } from './nudges/registry.js';
import type { NudgeTrigger } from './nudges/trigger.js';
import { PeopleInteractions } from './people-interactions.js';
import { SchedulerTick } from './scheduler.js';
import { SearchSweep } from './search-sweep.js';
import { SpoolClient } from './sandbox/spool-client.js';
import { SpoolSweeper } from './sandbox/spool-sweeper.js';

/** The connection budget is in 02-architecture §8.1.1. */
const MAIN_CONNECTIONS = 10;
const OPS_CONNECTIONS = 3;

/** Where the owner revokes a device: Settings → Account & devices (T0.4-09, T0.9-01). */
const DEVICES_PATH = '/settings/account';

type WorkerEnv = Pick<Env, 'DATABASE_URL' | 'OPS_DATABASE_URL'> &
  Partial<
    Pick<
      Env,
      | 'MEDIA_SPOOL_DIR'
      | 'RESEND_API_KEY'
      | 'MAIL_FROM'
      | 'ALERT_EMAIL'
      | 'ALERT_LOCALE'
      | 'ALERT_RULES_DIR'
      | 'WEB_ORIGIN'
      | 'RUNBOOK_BASE_URL'
      | 'AI_FAKE'
      | 'OPENROUTER_MANAGEMENT_KEY'
      | 'OPENROUTER_KEY_HASH'
      | 'OPENROUTER_OPS_KEY_HASH'
    >
  >;

/** For tests: channels and a clock instead of the real ones. */
export interface WorkerOverrides {
  mailer?: Mailer;
  pushes?: AlertPushes;
  clock?: () => Date;
  /** OpenRouter's lists of models, without the network. */
  fetchModels?: () => Promise<CatalogModel[]>;
  /** OpenRouter's activity for the cost reconciliation, without the network. */
  activity?: ActivitySource;
  /** Nudge triggers instead of `NUDGE_TRIGGERS`. */
  triggers?: readonly NudgeTrigger[];
  /** Where nudge candidates go instead of the delivery policy. */
  nudgeSink?: NudgeSink;
}

/** The keys to reconcile, or none: no management key, or fake AI (development and tests never call OpenRouter). */
function costKeysOf(env: WorkerEnv, activity: ActivitySource | undefined): CostKeys | undefined {
  const source =
    activity ??
    (env.OPENROUTER_MANAGEMENT_KEY && !env.AI_FAKE
      ? createOpenRouterActivity({ managementKey: env.OPENROUTER_MANAGEMENT_KEY })
      : undefined);
  if (!source) return undefined;
  return {
    activity: source,
    hashes: {
      ...(env.OPENROUTER_KEY_HASH && { ai: env.OPENROUTER_KEY_HASH }),
      ...(env.OPENROUTER_OPS_KEY_HASH && { ops: env.OPENROUTER_OPS_KEY_HASH }),
    },
  };
}

@Module({})
export class WorkerModule {
  /** `onStopped` runs after the last job has finished. */
  static forRoot(
    env: WorkerEnv,
    log: Logger,
    onStopped?: () => Promise<void>,
    overrides: WorkerOverrides = {},
  ): DynamicModule {
    const onError: DatabaseOptions['onError'] = (error, source) =>
      source === 'after-commit'
        ? log.warn('Search index refresh after commit failed', { error })
        : log.warn('Idle database connection failed', { error });
    const app = createDatabase(env.DATABASE_URL, { max: MAIN_CONNECTIONS, onError });
    const ops = createDatabase(env.OPS_DATABASE_URL, { max: OPS_CONNECTIONS, onError });
    const stopped = async () => {
      await Promise.all([app.close(), ops.close()]);
      await onStopped?.();
    };
    const mailer =
      overrides.mailer ??
      (env.RESEND_API_KEY
        ? createResendMailer({
            apiKey: env.RESEND_API_KEY,
            from: env.MAIL_FROM ?? 'Dawwen <alerts@dawwen.toctive.com>',
          })
        : // Development: printed where the worker runs, never into the collected logs.
          createConsoleMailer((text) => process.stdout.write(text)));
    const webOrigin = env.WEB_ORIGIN ?? 'http://localhost:8081';
    const clock = overrides.clock ?? (() => new Date());
    // One registry for the tick, the evaluation and the materializer: they agree on the kinds that run.
    const triggers = new TriggerRegistry(overrides.triggers);
    return {
      module: WorkerModule,
      imports: [BossModule.forRoot(env.DATABASE_URL, log, stopped)],
      providers: [
        {
          provide: NightlyJobs,
          inject: [PgBoss],
          useFactory: (boss: PgBoss) => new NightlyJobs(boss, ops, log),
        },
        {
          provide: CatalogSync,
          inject: [PgBoss],
          useFactory: (boss: PgBoss) =>
            new CatalogSync(boss, ops, log, {
              fetchModels: overrides.fetchModels,
              clock,
            }),
        },
        {
          provide: BudgetReconcile,
          inject: [PgBoss],
          useFactory: (boss: PgBoss) => new BudgetReconcile(boss, app, ops, log, clock),
        },
        {
          provide: CostRollups,
          inject: [PgBoss],
          useFactory: (boss: PgBoss) =>
            new CostRollups(boss, app, ops, log, clock, costKeysOf(env, overrides.activity)),
        },
        {
          provide: NudgeEvaluation,
          inject: [PgBoss],
          useFactory: (boss: PgBoss) =>
            new NudgeEvaluation(
              boss,
              app,
              log,
              clock,
              triggers,
              overrides.nudgeSink ?? noDelivery(log),
            ),
        },
        {
          provide: NudgeMaterializer,
          inject: [PgBoss],
          useFactory: (boss: PgBoss) => new NudgeMaterializer(boss, app, ops, log, clock, triggers),
        },
        {
          provide: SchedulerTick,
          inject: [PgBoss, NudgeEvaluation],
          useFactory: (boss: PgBoss, nudges: NudgeEvaluation) =>
            new SchedulerTick(boss, app, ops, log, clock, [nudges.runs()]),
        },
        {
          provide: PeopleInteractions,
          inject: [PgBoss],
          useFactory: (boss: PgBoss) => new PeopleInteractions(boss, app, log, clock),
        },
        {
          provide: ConfirmationExpiry,
          inject: [PgBoss],
          useFactory: (boss: PgBoss) => new ConfirmationExpiry(boss, app, ops, log, clock),
        },
        {
          provide: SearchSweep,
          inject: [PgBoss],
          useFactory: (boss: PgBoss) => new SearchSweep(boss, app, ops, log),
        },
        {
          provide: SecurityAlerts,
          inject: [PgBoss],
          useFactory: async (boss: PgBoss) =>
            new SecurityAlerts(boss, app, ops, {
              rules: await loadSecurityRules(env.ALERT_RULES_DIR),
              mailer,
              pushes: overrides.pushes ?? noAlertPushes,
              operator: env.ALERT_EMAIL
                ? { email: env.ALERT_EMAIL, locale: env.ALERT_LOCALE ?? 'ar' }
                : undefined,
              links: {
                devices: new URL(DEVICES_PATH, webOrigin).href,
                runbooks:
                  env.RUNBOOK_BASE_URL ?? 'https://github.com/toctive-com/dawwen/blob/main/',
              },
              clock,
              log,
            }),
        },
        // The only way the worker opens files from outside: through the sandbox (02-architecture §8.1.2).
        {
          provide: SpoolClient,
          useValue: new SpoolClient({ spoolDir: env.MEDIA_SPOOL_DIR ?? '/spool' }),
        },
        {
          provide: SpoolSweeper,
          inject: [SpoolClient],
          useFactory: (spool: SpoolClient) => new SpoolSweeper(spool, log),
        },
      ],
    };
  }
}
