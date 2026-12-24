// SPDX-License-Identifier: AGPL-3.0-only
import type { Logger } from '@dawwen/observability';
import type { OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import type { SpoolClient } from './spool-client.js';

const EVERY_MS = 15 * 60 * 1000;

/**
 * Deletes spool entries that no job waits for any more: a late answer after a timeout, the input of a worker that
 * stopped. They hold people's recordings and mail, so they do not stay on the disk (02-architecture §8.1.2 item 2).
 */
export class SpoolSweeper implements OnApplicationBootstrap, OnApplicationShutdown {
  #timer: NodeJS.Timeout | undefined;

  constructor(
    private readonly spool: SpoolClient,
    private readonly log: Logger,
  ) {}

  onApplicationBootstrap(): void {
    void this.sweep();
    this.#timer = setInterval(() => void this.sweep(), EVERY_MS);
    this.#timer.unref();
  }

  onApplicationShutdown(): void {
    clearInterval(this.#timer);
  }

  async sweep(): Promise<void> {
    try {
      const removed = await this.spool.sweep();
      if (removed > 0) this.log.info('Stale spool entries removed', { count: removed });
    } catch (error) {
      this.log.warn('Spool sweep failed', { error });
    }
  }
}
