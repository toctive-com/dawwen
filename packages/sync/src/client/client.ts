// SPDX-License-Identifier: AGPL-3.0-only
// The sync client of a device (02-architecture §3.3, §3.4): screens read with `useQuery`, write with `write(command)` and
// watch `status$`. Nothing else of PowerSync reaches a screen, so the engine below can change (§3.3 fallback).
import {
  type Command,
  createIdGenerator,
  issueCommand,
  replayRejected,
  type Session,
  type Touches,
} from '@dawwen/core';
import { type CommonPowerSyncDatabase, SyncStreamConnectionMethod } from '@powersync/common';
import type { z } from 'zod';
import { createAuthenticator, createUploader, type SyncApi } from './connector.js';
import { createOutbox, createRejectedStore } from './outbox.js';
import { createDeviceRepo } from './repo.js';

/** What a screen may know about sync (T0.5-10 shows it). */
export interface SyncState {
  /** A stream to PowerSync is open. */
  connected: boolean;
  connecting: boolean;
  uploading: boolean;
  downloading: boolean;
  /** The device has had all its data at least once. */
  hasSynced: boolean;
  lastSyncedAt: string | undefined;
  /** Commands that wait for their upload. */
  pending: number;
  /** Commands that this build could not send; they go again after an update (§3.4 rule 15). */
  kept: number;
  /** The server refused this build (`426 E_CLIENT_TOO_OLD`): show "update required" (T0.5-10). */
  updateRequired: boolean;
}

export interface Observable<T> {
  get: () => T;
  subscribe: (listener: (value: T) => void) => () => void;
}

export interface SyncClientOptions {
  /** PowerSync's database with `APP_SCHEMA`, opened by the platform. One per user. */
  db: CommonPowerSyncDatabase;
  api: SyncApi;
  /** Where devices reach PowerSync, such as `https://sync.example.com`. */
  powerSyncUrl: string;
  session: Session;
  deviceId: string;
  /** This build (`buildIdSchema`), such as `web-3`. */
  buildId: string;
  /**
   * How the stream reaches PowerSync. `web-socket` where a reset HTTP/2 stream is never reported to the page (WebKit):
   * there the device would not notice that PowerSync went away, and would never connect again. Default `http`.
   */
  transport?: 'http' | 'web-socket';
  clock?: () => Date;
  newId?: () => string;
}

const INITIAL: SyncState = {
  connected: false,
  connecting: false,
  uploading: false,
  downloading: false,
  hasSynced: false,
  lastSyncedAt: undefined,
  pending: 0,
  kept: 0,
  updateRequired: false,
};

/** Commands in the upload queue: PowerSync's `ps_crud`, whose rows of other tables are only local effects. */
const PENDING = `SELECT count(*) AS n FROM ps_crud WHERE json_extract(data, '$.type') = 'client_commands'`;

export class SyncClient {
  readonly db: CommonPowerSyncDatabase;
  readonly status$: Observable<SyncState>;
  private state: SyncState = INITIAL;
  private readonly listeners = new Set<(state: SyncState) => void>();
  private readonly clock: () => Date;
  private readonly newId: () => string;
  private readonly stopListening: () => void;
  /** The last refresh started: an older one that ends later would publish counts from before a write. */
  private refreshes = 0;

  constructor(private readonly options: SyncClientOptions) {
    this.db = options.db;
    this.clock = options.clock ?? (() => new Date());
    this.newId =
      options.newId ??
      createIdGenerator({
        now: () => this.clock().getTime(),
        randomBytes: (length) => globalThis.crypto.getRandomValues(new Uint8Array(length)),
      });
    this.status$ = {
      get: () => this.state,
      subscribe: (listener) => {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
      },
    };
    this.stopListening = this.db.registerListener({
      statusChanged: () => void this.refresh(),
    });
  }

  /**
   * Runs a command on this device and queues it for the server, in one local transaction (§3.4). The change is visible at
   * once. Throws the command's `CommandError` when it refuses, and then nothing changed.
   */
  async write<Args extends z.ZodType, T extends Touches>(
    command: Command<string, Args, T>,
    args: z.input<Args>,
  ): Promise<string> {
    const { session, deviceId, buildId } = this.options;
    const id = await this.db.writeTransaction((tx) =>
      issueCommand(command, args, {
        repo: createDeviceRepo(tx, { session, clock: this.clock }),
        outbox: createOutbox(tx),
        session,
        now: this.clock(),
        deviceId,
        buildId,
        newId: this.newId,
      }),
    );
    // The command is stored: `status$` counts it before this returns. A failed count is corrected by the next one.
    await this.refresh().catch(() => undefined);
    return id;
  }

  /** Opens the stream and uploads what waits. Offline, PowerSync keeps trying; nothing is lost meanwhile. */
  async connect(): Promise<void> {
    const { api, buildId, powerSyncUrl } = this.options;
    const onTooOld = (updateRequired: boolean) => {
      if (updateRequired === this.state.updateRequired) return;
      this.publish({ ...this.state, updateRequired });
    };
    await this.db.connect({
      powerSyncEndpoint: powerSyncUrl,
      connectionMethod:
        this.options.transport === 'web-socket'
          ? SyncStreamConnectionMethod.WEB_SOCKET
          : SyncStreamConnectionMethod.HTTP,
      authenticator: createAuthenticator(api, { clock: this.clock, onTooOld }),
      upload: createUploader({
        api,
        buildId,
        clock: this.clock,
        onTooOld,
        onSettled: () => void this.refresh(),
      }),
    });
  }

  disconnect(): Promise<void> {
    return this.db.disconnect();
  }

  /**
   * Queues again the commands that an older build could not send (§3.4 rule 15). Call it after the start of the app; it does
   * nothing while commands wait in the queue. Returns how many it queued.
   */
  async replayRejected(): Promise<number> {
    const queued = await this.db.writeTransaction(async (tx) => {
      const [waiting] = await tx.getAll<{ n: number }>(PENDING);
      if ((waiting?.n ?? 0) > 0) return 0;
      return replayRejected({
        rejected: createRejectedStore(tx),
        outbox: createOutbox(tx),
        buildId: this.options.buildId,
        now: this.clock(),
        newId: this.newId,
      });
    });
    await this.refresh().catch(() => undefined);
    return queued;
  }

  /** Stops the stream and closes the database. */
  async close(): Promise<void> {
    this.stopListening();
    this.listeners.clear();
    await this.db.close();
  }

  private async refresh(): Promise<void> {
    if (this.db.closed) return;
    const refresh = (this.refreshes += 1);
    let pending: { n: number } | undefined;
    let kept: { n: number } | undefined;
    try {
      [[pending], [kept]] = await Promise.all([
        this.db.getAll<{ n: number }>(PENDING),
        this.db.getAll<{ n: number }>('SELECT count(*) AS n FROM local_rejected_commands'),
      ]);
    } catch (error) {
      // The database closed meanwhile (sign-out): there is nobody left to tell.
      if (this.db.closed) return;
      throw error;
    }
    if (refresh !== this.refreshes) return;
    const status = this.db.currentStatus;
    this.publish({
      connected: status.connected,
      connecting: status.connecting,
      uploading: status.dataFlowStatus.uploading ?? false,
      downloading: status.dataFlowStatus.downloading ?? false,
      hasSynced: status.hasSynced ?? false,
      lastSyncedAt: status.lastSyncedAt?.toISOString(),
      pending: pending?.n ?? 0,
      kept: kept?.n ?? 0,
      updateRequired: this.state.updateRequired,
    });
  }

  private publish(state: SyncState): void {
    this.state = state;
    for (const listener of this.listeners) listener(state);
  }
}
