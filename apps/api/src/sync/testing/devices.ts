// SPDX-License-Identifier: AGPL-3.0-only
// Simulated devices for the integration tests of `POST /v1/sync/upload`: each one has its own session and sends batches
// exactly as the wire contract says (docs/api.md#sync-upload), without the client package. And what PowerSync would send
// each of them: the stream queries of the registry, run with the claims of its token.
import { getRandomValues } from 'node:crypto';
import { type CommandOutcome, createIdGenerator } from '@dawwen/core';
import { syncedTables } from '@dawwen/db';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { SessionTokens } from '../../auth/sessions.js';

/** A row of `client_commands`, as the connector sends it. */
export interface Envelope {
  id: string;
  name: string;
  v: number;
  args: unknown;
  client_seq: number;
  issued_at: string;
  device_id: string;
  build_id: string;
}

export interface Who {
  tenant: string;
  user: string;
}

export interface UploadAnswer {
  status: number;
  outcomes: CommandOutcome[];
  body: string;
}

/**
 * One device: a signed-in session, its outbox and its own UUIDv7 generator. `issue()` only queues, like a device that
 * is offline; `sync()` uploads the outbox in batches of at most 50 and forgets what the server answered.
 */
export class Device {
  readonly #app: NestFastifyApplication;
  #seq = 0;
  #outbox: Envelope[] = [];
  /** Its own ids, as `issueCommand()` makes them. */
  readonly newId = createIdGenerator({
    now: Date.now,
    randomBytes: (length) => getRandomValues(new Uint8Array(length)),
  });

  constructor(
    app: NestFastifyApplication,
    readonly who: Who,
    readonly session: SessionTokens,
    readonly build = 'ios-42',
    /** The clock of the device, for `issued_at`. Its offset from the server does not matter (§3.4 rule 2). */
    public clock: () => Date = () => new Date(),
  ) {
    this.#app = app;
  }

  get pending(): readonly Envelope[] {
    return this.#outbox;
  }

  /** Queues a command, as the local transaction of `issueCommand()` does, and returns its envelope. */
  issue(name: string, args: unknown, overrides: Partial<Envelope> = {}): Envelope {
    this.#seq += 1;
    const envelope: Envelope = {
      id: this.newId(),
      name,
      v: 1,
      args,
      client_seq: this.#seq,
      issued_at: this.clock().toISOString(),
      device_id: this.session.device_id,
      build_id: this.build,
      ...overrides,
    };
    this.#outbox.push(envelope);
    return envelope;
  }

  /** Sends the whole outbox and empties it when every batch was answered. */
  async sync(): Promise<CommandOutcome[]> {
    const outcomes: CommandOutcome[] = [];
    while (this.#outbox.length > 0) {
      const batch = this.#outbox.slice(0, 50);
      const answer = await this.send(batch);
      if (answer.status !== 200)
        throw new Error(`upload answered ${answer.status}: ${answer.body}`);
      outcomes.push(...answer.outcomes);
      this.#outbox = this.#outbox.slice(batch.length);
    }
    return outcomes;
  }

  /** Empties the outbox, as an answer to `send()` would. */
  forget(): void {
    this.#outbox = [];
  }

  /** One request with exactly these commands, whatever the outbox holds. */
  async send(
    commands: readonly unknown[],
    { sentAt = this.clock().toISOString(), build = this.build } = {},
  ): Promise<UploadAnswer> {
    return this.raw({ sent_at: sentAt, commands }, build);
  }

  /** Any body. */
  async raw(payload: unknown, build = this.build): Promise<UploadAnswer> {
    const response = await this.#app.inject({
      method: 'POST',
      url: '/v1/sync/upload',
      headers: {
        authorization: `Bearer ${this.session.access_token}`,
        'x-dawwen-build': build,
        'content-type': 'application/json',
      },
      payload: typeof payload === 'string' ? payload : JSON.stringify(payload),
    });
    const outcomes =
      response.statusCode === 200 ? response.json<{ outcomes: CommandOutcome[] }>().outcomes : [];
    return { status: response.statusCode, outcomes, body: response.body };
  }
}

export type View = Record<string, Record<string, unknown>[]>;

/**
 * What PowerSync sends to a device of `who`: every synced table of the registry, filtered as the generated streams of
 * `infra/powersync/sync.yaml` filter it (bucket, window, rows, least values, live rows), and read as the replication role reads it, past the
 * tenant policies. Rows are sorted by id, so two views compare equal when the devices would hold the same data.
 */
export async function viewOf(owner: NodePgDatabase, who: Who): Promise<View> {
  const view: View = {};
  for (const { name, bucket, windowed, rows, atLeast, live, columns } of syncedTables()) {
    const filters = [
      sql`tenant_id = ${who.tenant}`,
      ...(bucket === 'user' ? [sql`user_id = ${who.user}`] : []),
      ...(windowed ? [sql`in_window`] : []),
      ...Object.entries(rows).map(
        ([column, values]) =>
          // Drizzle writes an array as a list of parameters.
          sql`${sql.identifier(column)}::text IN ${values}`,
      ),
      ...Object.entries(atLeast).map(
        ([column, least]) => sql`${sql.identifier(column)} >= ${least}`,
      ),
      ...(live ? [sql`deleted_at IS NULL`] : []),
    ];
    const selected = sql.join(
      ['id', ...Object.keys(columns)].map((column) => sql.identifier(column)),
      sql`, `,
    );
    const result = await owner.execute<Record<string, unknown>>(
      sql`SELECT ${selected} FROM ${sql.identifier(name)} WHERE ${sql.join(filters, sql` AND `)} ORDER BY id`,
    );
    view[name] = result.rows;
  }
  return view;
}
