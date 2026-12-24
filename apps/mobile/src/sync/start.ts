// SPDX-License-Identifier: AGPL-3.0-only
import { SyncClient } from '@dawwen/sync/client';
import { API_URL } from '../api-url';
import type { SessionManager } from '../auth/session';
import { createDeviceApi, type DeviceApi } from './api';
import { channelOf } from './channel';
import { BUILD_NUMBER, POWERSYNC_URL } from './config';
import { openDatabase } from './database';

export interface SignedIn {
  userId: string;
  tenantId: string;
  deviceId: string;
}

export interface Sync {
  client: SyncClient;
  api: DeviceApi;
}

/** `undefined` where the platform has no sync yet (database.native.ts). */
export type StartSync = (who: SignedIn, session: SessionManager) => Promise<Sync | undefined>;

export const startSync: StartSync = async ({ userId, tenantId, deviceId }, session) => {
  const db = await openDatabase(userId);
  if (!db) return undefined;
  const buildId = `${channelOf()}-${BUILD_NUMBER}`;
  const api = createDeviceApi(API_URL, session, buildId);
  const client = new SyncClient({
    db,
    api,
    powerSyncUrl: POWERSYNC_URL,
    session: { tenantId, userId },
    deviceId,
    buildId,
    // Over HTTP, WebKit (Safari, the desktop app) never learns that PowerSync reset the stream, for example in a restart,
    // and stays on a dead stream until a reload. A WebSocket's close reaches every browser (SPIKE-01).
    transport: 'web-socket',
  });
  return { client, api };
};
