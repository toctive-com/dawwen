// SPDX-License-Identifier: AGPL-3.0-only
// The channel of the web app and of the desktop app, which runs the same bundle. Phones use channel.native.ts.
import type { ClientChannel } from '@dawwen/core';
import { isTauri } from '@tauri-apps/api/core';

export const channelOf = (): ClientChannel => (isTauri() ? 'desktop' : 'web');
