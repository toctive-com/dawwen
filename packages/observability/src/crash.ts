// SPDX-License-Identifier: AGPL-3.0-only
import type { Logger } from './logger.js';

/** The parts of `process` that are used here. */
interface Process {
  on: (event: 'uncaughtException', listener: (error: unknown) => void) => unknown;
  exit: (code: number) => unknown;
}

/**
 * Logs an error that nothing caught, also one in a promise, and ends the process: its state is not known any more.
 * Node itself would print the message, which often quotes a note.
 */
export function logCrashes(log: Logger, target: Process = process): void {
  target.on('uncaughtException', (error) => {
    try {
      log.error('Crashed', { error });
    } finally {
      target.exit(1);
    }
  });
}
