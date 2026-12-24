// SPDX-License-Identifier: AGPL-3.0-only
// PowerSync's database in a browser and in the desktop app. Phones use database.native.ts.
import { APP_SCHEMA } from '@dawwen/sync/client';
import { type CommonPowerSyncDatabase, PowerSyncDatabase } from '@powersync/web';

/**
 * Metro cannot bundle PowerSync's worker, so `powersync-web copy-assets` puts the built one into public/ before every
 * build (package.json). One worker runs both SQLite and the stream.
 */
const WORKER = '/@powersync/worker.js';

/**
 * The desktop app on macOS and Linux serves its pages from `tauri://localhost`, where WebKit refuses PowerSync's worker
 * as a cross-origin module (SPIKE-01, docs/spikes/SPIKE-01.md). Until the shell serves them from an origin that allows
 * workers, the app there keeps its own theme and language. Windows uses `http://tauri.localhost` and syncs.
 */
const canRunWorkers = () => globalThis.location?.protocol !== 'tauri:';

/**
 * One file per user, so that another account on the same browser never sees these rows. IndexedDB until T0.5-13 moves
 * it to OPFS; signing out keeps it (F0.4: a session that ends never deletes local data).
 */
export function openDatabase(userId: string): CommonPowerSyncDatabase | undefined {
  if (!canRunWorkers()) return undefined;
  return new PowerSyncDatabase({
    schema: APP_SCHEMA,
    database: { dbFilename: `dawwen-${userId}.db`, worker: WORKER },
    sync: { worker: WORKER },
  });
}
