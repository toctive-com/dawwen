// SPDX-License-Identifier: AGPL-3.0-only
// Waits for NOTIFY of other processes. This needs its own connection, outside the pool.
import pg from 'pg';

export interface ListenOptions {
  channel: string;
  /** Also called after every (re)connect, because what was sent before that is lost. */
  onNotify: () => void;
  onError: (error: Error) => void;
  /** Pause before the next attempt after the connection failed. */
  retryMs?: number;
}

/** Listens until the returned function is called. A lost connection is replaced. */
export function listen(
  connectionString: string,
  { channel, onNotify, onError, retryMs = 5000 }: ListenOptions,
): () => Promise<void> {
  let stopped = false;
  let client: pg.Client | undefined;
  let timer: NodeJS.Timeout | undefined;
  let connecting = connect();

  async function connect(): Promise<void> {
    const current = new pg.Client({
      connectionString,
      keepAlive: true,
      // Without an answer, it would wait for minutes, and so would a shutdown.
      connectionTimeoutMillis: 10_000,
    });
    client = current;
    let failed = false;
    const fail = (error: Error) => {
      if (failed || stopped) return;
      failed = true;
      onError(error);
      current.end().catch(() => undefined);
      timer = setTimeout(() => {
        connecting = connect();
      }, retryMs);
    };
    current.on('error', fail);
    current.on('end', () => fail(new Error('The connection was closed')));
    current.on('notification', onNotify);
    try {
      await current.connect();
      await current.query(`LISTEN ${current.escapeIdentifier(channel)}`);
      if (!stopped) onNotify();
    } catch (error) {
      fail(error as Error);
    }
  }

  return async () => {
    stopped = true;
    clearTimeout(timer);
    await connecting;
    await client?.end().catch(() => undefined);
  };
}
