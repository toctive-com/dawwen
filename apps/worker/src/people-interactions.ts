// SPDX-License-Identifier: AGPL-3.0-only
// `people.interaction` (F3.6 Behavior 5, T3.6-04): moves `people.last_interaction_at` of one person to their latest
// interaction. Commands send the job in their transaction (@dawwen/db commands/interactions.ts); later the WhatsApp
// (F9.4), calendar (F4.6) and meeting (F8.4) writers send it too, through `sendPersonInteraction()`.
//
// Idempotent and monotonic: the job names the person only, the time comes from the rows, and the update only moves the
// column forward (`touchLastInteraction()`), so a retry, a replay or a job that runs late writes nothing wrong.
import {
  type Database,
  PERSON_INTERACTION,
  type PersonInteractionJob,
  runPersonInteraction,
  SENT_QUEUES,
  type TouchResult,
} from '@dawwen/db';
import { type Logger, withJobSpan } from '@dawwen/observability';
import type { OnApplicationBootstrap } from '@nestjs/common';
import type { PgBoss } from 'pg-boss';
import { z } from 'zod';
import { DEAD_LETTERS } from './nightly.js';

/** One small update: a failure is a database hiccup, worth a few quick tries before a person looks. */
const TRIES = { retryLimit: 4, retryDelay: 5, retryBackoff: true } as const;
/** A run is one statement; a worker killed in it gives the job back this soon. */
export const EXPIRE_SECONDS = 60;
/**
 * How often an idle worker asks for jobs. F3.6 AC4 wants the column within a minute of the item; pg-boss's default
 * of two seconds is kept well inside it, also behind a retry.
 */
export const POLLING_SECONDS = 2;

const payloadSchema = z.object({ tenant_id: z.uuid(), person_id: z.uuid() });

export class PeopleInteractions implements OnApplicationBootstrap {
  constructor(
    private readonly boss: PgBoss,
    /** Writes `people` per tenant, under its row-level security. */
    private readonly app: Database,
    private readonly log: Logger,
    private readonly clock: () => Date,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.boss.createQueue(DEAD_LETTERS);
    // The policy of the senders (SENT_QUEUES): per person one waiting and one running.
    await this.boss.createQueue(PERSON_INTERACTION, SENT_QUEUES[PERSON_INTERACTION]);
    await this.boss.updateQueue(PERSON_INTERACTION, {
      ...TRIES,
      expireInSeconds: EXPIRE_SECONDS,
      deadLetter: DEAD_LETTERS,
    });
    await this.boss.work<PersonInteractionJob>(
      PERSON_INTERACTION,
      { pollingIntervalSeconds: POLLING_SECONDS },
      ([job]) =>
        job
          ? withJobSpan(PERSON_INTERACTION, job, async () => void (await this.run(job.data)))
          : Promise.resolve(),
    );
  }

  /** One job. A payload that is not a tenant and a person fails at once, to the dead letters after its tries. */
  async run(data: unknown): Promise<TouchResult> {
    const parsed = payloadSchema.safeParse(data);
    if (!parsed.success)
      throw new Error(`A ${PERSON_INTERACTION} job without a tenant and a person`);
    const result = await runPersonInteraction(this.app, parsed.data, this.clock());
    if (result.moved)
      this.log.debug('Last interaction moved', { tenant_id: parsed.data.tenant_id });
    return result;
  }
}
