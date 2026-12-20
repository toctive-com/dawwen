// SPDX-License-Identifier: AGPL-3.0-only
// The catalog in memory, so that choosing a model needs no query (03-ai §1.4).
import { type Database, listen } from '@dawwen/db';
import type { Catalog } from '../registry/types.js';
import { CATALOG_CHANGED, readCatalog } from './store.js';

/** In case a message was lost. */
const REFRESH_MS = 10 * 60_000;

export interface CatalogCache {
  current: () => Catalog;
  stop: () => Promise<void>;
}

/** Fails when the first read fails. Later failures are reported, and the last catalog stays in use. */
export async function startCatalogCache(
  db: Database,
  connectionString: string,
  onError: (error: Error) => void,
): Promise<CatalogCache> {
  let catalog = await readCatalog(db);
  let running: Promise<void> | undefined;
  let again = false;

  const read = async () => {
    try {
      do {
        again = false;
        try {
          catalog = await readCatalog(db);
        } catch (error) {
          onError(error as Error);
        }
      } while (again);
    } finally {
      running = undefined;
    }
  };
  const refresh = () => {
    // A change during a read may be missing from it.
    if (running) again = true;
    else running = read();
  };

  const stopListening = listen(connectionString, {
    channel: CATALOG_CHANGED,
    onNotify: refresh,
    onError,
  });
  const timer = setInterval(refresh, REFRESH_MS);
  timer.unref();
  return {
    current: () => catalog,
    stop: async () => {
      clearInterval(timer);
      await stopListening();
      await running;
    },
  };
}
