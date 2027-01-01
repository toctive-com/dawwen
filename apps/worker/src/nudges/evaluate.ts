// SPDX-License-Identifier: AGPL-3.0-only
// `nudge.evaluate` (E3 F3.7 Behavior 1–2): runs the trigger of one kind for one user, in that user's tenant, and hands
// the candidates that are new to the delivery step. `scheduler.tick` starts it from the user's `scheduled_runs` row
// with `singletonKey = <run id>:<due time>` (02-architecture §7.2), so a run starts one job however often the tick
// restarts. A retry of the job proposes the same candidates again; those already stored as a notification
// (`notifications.dedupe_key`, unique per tenant) are left out, so nothing reaches the owner twice.
import { type NudgeKind, nudgeDedupeKey, nudgeKindSchema, nudgeRuleId } from '@dawwen/core';
import { type Database, type DueRun, schema, type Transaction } from '@dawwen/db';
import { type Logger, withJobSpan } from '@dawwen/observability';
import type { OnApplicationBootstrap } from '@nestjs/common';
import { inArray } from 'drizzle-orm';
import type { PgBoss } from 'pg-boss';
import { z } from 'zod';
import { DEAD_LETTERS } from '../nightly.js';
import type { RunHandler, RunPlan } from '../scheduler.js';
import type { TriggerRegistry } from './registry.js';
import { lastRunAt, nextRunAt, userZone } from './schedule.js';
import { candidateSchema, DEFAULT_GRACE_MINUTES, type ValidCandidate } from './trigger.js';

export const NUDGE_EVALUATE = 'nudge.evaluate';

const TRIES = { retryLimit: 2, retryDelay: 30, retryBackoff: true } as const;
/** A trigger reads a few indexed rows of one user; the stage budget of §6.1 jobs. */
const EXPIRE_SECONDS = 120;

/** The payload of `nudge.evaluate`: ids, a kind and a time, never the user's text. */
export const evaluationJobSchema = z.object({
  tenant_id: z.uuid(),
  user_id: z.uuid(),
  run_id: z.uuid(),
  kind: nudgeKindSchema,
  due_at: z.iso.datetime({ offset: true }),
});
export type EvaluationJob = z.infer<typeof evaluationJobSchema>;

/** The `scheduled_runs.payload` of a nudge run. */
const runPayloadSchema = z.object({ kind: nudgeKindSchema });

/** A candidate the owner has not been sent yet, with the `notifications.dedupe_key` it would be stored under. */
export interface ProposedNudge extends Omit<ValidCandidate, 'dedupe_key'> {
  kind: NudgeKind;
  /** `nudge:<kind>:<trigger's key>` (`nudgeDedupeKey`). */
  dedupe_key: string;
}

/** The new candidates of one evaluation, best first, in its transaction. */
export interface NudgeBatch {
  tx: Transaction;
  tenantId: string;
  userId: string;
  kind: NudgeKind;
  dueAt: Date;
  now: Date;
  zone: string;
  nudges: readonly ProposedNudge[];
}

/**
 * Where the candidates go: the nudge rows of the F4.3 `decide()` engine (levels, caps, windows, cooldown, ranking;
 * T3.7-03), then the composer (T3.7-04) and `notify.send`. It writes in the evaluation's transaction, so a failed
 * evaluation leaves nothing behind and its retry starts clean.
 */
export interface NudgeSink {
  offer: (batch: NudgeBatch) => Promise<void>;
}

/** Until the delivery policy exists (T3.7-03), candidates are counted and dropped: nothing reaches the owner. */
export const noDelivery = (log: Logger): NudgeSink => ({
  offer: ({ tenantId, kind, nudges }) => {
    log.info('Nudge candidates wait for the delivery policy', {
      tenant_id: tenantId,
      component: kind,
      count: nudges.length,
    });
    return Promise.resolve();
  },
});

export interface EvaluationResult {
  /** Candidates handed to the sink. */
  proposed: number;
  /** Candidates left out: already a notification, or a second one with the same key. */
  duplicates: number;
}

export class NudgeEvaluation implements OnApplicationBootstrap {
  constructor(
    private readonly boss: PgBoss,
    /** Evaluates per tenant, under its row-level security. */
    private readonly app: Database,
    private readonly log: Logger,
    private readonly clock: () => Date,
    private readonly registry: TriggerRegistry,
    private readonly sink: NudgeSink,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.boss.createQueue(DEAD_LETTERS);
    // `exclusive`: one job waiting or running per key (`<run id>:<due time>`), so a due run never starts twice.
    await this.boss.createQueue(NUDGE_EVALUATE, { policy: 'exclusive' });
    await this.boss.updateQueue(NUDGE_EVALUATE, {
      ...TRIES,
      expireInSeconds: EXPIRE_SECONDS,
      deadLetter: DEAD_LETTERS,
    });
    await this.boss.work(NUDGE_EVALUATE, ([job]) =>
      job
        ? withJobSpan(NUDGE_EVALUATE, job, async () => void (await this.evaluate(job.data)))
        : Promise.resolve(),
    );
  }

  /** What the tick does with a due nudge run. */
  runs(): RunHandler {
    return nudgeRunHandler(this.registry);
  }

  /** One evaluation. A trigger that fails or returns a candidate that is not valid fails the job, to be tried again. */
  async evaluate(data: unknown): Promise<EvaluationResult> {
    const job = evaluationJobSchema.parse(data);
    const trigger = this.registry.get(job.kind);
    if (!trigger) {
      // Removed since the tick started the run; the tick stops its runs.
      this.log.warn('A nudge run has no trigger', {
        tenant_id: job.tenant_id,
        component: job.kind,
      });
      return { proposed: 0, duplicates: 0 };
    }
    const [dueAt, now] = [new Date(job.due_at), this.clock()];
    const scope = { tenantId: job.tenant_id, userId: job.user_id };
    const result = await this.app.withTenant(scope, async (tx) => {
      const zone = await userZone(tx, job.user_id);
      const found = await trigger.evaluate({ ...scope, tx, dueAt, now, zone });
      const best = bestPerKey(job.kind, found);
      const stored = await storedKeys(tx, [...best.keys()]);
      const nudges = [...best.values()]
        .filter(({ dedupe_key }) => !stored.has(dedupe_key))
        .sort((a, b) => b.score - a.score || a.dedupe_key.localeCompare(b.dedupe_key));
      if (nudges.length > 0) {
        await this.sink.offer({ ...scope, tx, kind: job.kind, dueAt, now, zone, nudges });
      }
      return { proposed: nudges.length, duplicates: found.length - nudges.length };
    });
    this.log.info('Nudges evaluated', {
      tenant_id: job.tenant_id,
      component: job.kind,
      count: result.proposed,
    });
    return result;
  }
}

/** Validates the candidates and keeps the best of those that share a key. */
function bestPerKey(kind: NudgeKind, found: readonly unknown[]): Map<string, ProposedNudge> {
  const best = new Map<string, ProposedNudge>();
  for (const each of found) {
    const candidate = candidateSchema.parse(each);
    const nudge: ProposedNudge = {
      ...candidate,
      kind,
      dedupe_key: nudgeDedupeKey(kind, candidate.dedupe_key),
    };
    const kept = best.get(nudge.dedupe_key);
    if (!kept || nudge.score > kept.score) best.set(nudge.dedupe_key, nudge);
  }
  return best;
}

/** The keys among `keys` that are stored as a notification of the tenant already. */
async function storedKeys(tx: Transaction, keys: string[]): Promise<Set<string>> {
  if (keys.length === 0) return new Set();
  const rows = await tx
    .select({ key: schema.notifications.dedupe_key })
    .from(schema.notifications)
    .where(inArray(schema.notifications.dedupe_key, keys));
  return new Set(rows.map(({ key }) => key));
}

/**
 * A due nudge run starts `nudge.evaluate` and moves to the trigger's next time in the user's zone. After downtime the
 * run fires once, for the latest time of its schedule that has come, if that is within the trigger's grace; otherwise
 * it is skipped, so a worker that was down sends no burst of missed nudges (§7.2). A run whose kind has no trigger, or
 * whose rule id is not the kind's, stops (`next_run_at` NULL) until T3.7-02 materializes it again.
 */
export function nudgeRunHandler(registry: TriggerRegistry): RunHandler {
  return {
    kind: 'nudge',
    plan: async (run: DueRun, tx: Transaction, now: Date): Promise<RunPlan> => {
      const payload = runPayloadSchema.safeParse(run.payload);
      const trigger = payload.success ? registry.get(payload.data.kind) : undefined;
      if (
        !payload.success ||
        !trigger ||
        run.ruleId !== nudgeRuleId(run.tenantId, run.userId, payload.data.kind)
      ) {
        return { next: null, skipped: 'unknown' };
      }
      const zone = await userZone(tx, run.userId);
      const next = nextRunAt(trigger.schedule, now, zone);
      const graceMs = (trigger.graceMinutes ?? DEFAULT_GRACE_MINUTES) * 60_000;
      const dueAt = occurrenceToRun(
        run.nextRunAt,
        lastRunAt(trigger.schedule, now, zone),
        now,
        graceMs,
      );
      if (!dueAt) return { next, skipped: 'late' };
      const data: EvaluationJob = {
        tenant_id: run.tenantId,
        user_id: run.userId,
        run_id: run.id,
        kind: trigger.kind,
        due_at: dueAt.toISOString(),
      };
      return { job: { name: NUDGE_EVALUATE, data }, dueAt, next };
    },
  };
}

/**
 * The time a due run fires for: the later of the row's time and the schedule's latest time at or before `now` (after
 * downtime the row may have missed several; it fires once, for the latest), when that is within the grace; none when it
 * is older.
 */
export function occurrenceToRun(
  stored: Date,
  latest: Date,
  now: Date,
  graceMs: number,
): Date | undefined {
  const due = latest > stored ? latest : stored;
  return now.getTime() - due.getTime() <= graceMs ? due : undefined;
}
