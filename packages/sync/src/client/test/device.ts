// SPDX-License-Identifier: AGPL-3.0-only
// For the tests of the sync client: PowerSync's own database on this computer, with the schema of the devices. It is the
// SQLite core and the views that phones, browsers and the desktop app run, through PowerSync's Node SDK.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PowerSyncDatabase } from '@powersync/node';
import { APP_SCHEMA } from '../index.js';

export interface TestDevice {
  db: PowerSyncDatabase;
  close: () => Promise<void>;
}

export async function openDevice(): Promise<TestDevice> {
  const directory = mkdtempSync(join(tmpdir(), 'dawwen-device-'));
  const db = new PowerSyncDatabase({
    schema: APP_SCHEMA,
    database: {
      dbFilename: 'device.sqlite',
      dbLocation: directory,
      // No native module to build: Node's own SQLite with PowerSync's extension.
      implementation: { type: 'node:sqlite' },
    },
  });
  await db.init();
  return {
    db,
    close: async () => {
      await db.close();
      rmSync(directory, { recursive: true, force: true });
    },
  };
}
