// SPDX-License-Identifier: AGPL-3.0-only
// The updater of the desktop app (F0.7, T0.7-10) through the commands of apps/desktop/src-tauri/src/updater.rs. The Rust
// side checks every signature; this side only asks, shows and chooses the moment. A browser and a phone have no updater
// here: the web updates with the server, a phone through its store and EAS Update.
import { invoke, isTauri } from '@tauri-apps/api/core';

export const UPDATE_CHANNELS = ['stable', 'beta'] as const;
export type UpdateChannel = (typeof UPDATE_CHANNELS)[number];

export interface UpdateOffer {
  version: string;
  notes: string | null;
  /** The AppImage and the installers of Windows and macOS replace themselves; a `.deb` or `.rpm` is downloaded by hand. */
  installsInPlace: boolean;
  releasePage: string;
}

/** The words of updater.rs. Anything else, such as a broken bridge, counts as `unavailable`. */
export const UPDATE_PROBLEMS = ['off', 'refused', 'unavailable', 'manual'] as const;
export type UpdateProblem = (typeof UPDATE_PROBLEMS)[number];

export interface DesktopBridge {
  invoke: <T>(command: string, args?: Record<string, unknown>) => Promise<T>;
}

export interface DesktopUpdater {
  channel: () => Promise<UpdateChannel>;
  setChannel: (channel: UpdateChannel) => Promise<void>;
  /** `null`: this is the newest version of the channel. */
  check: () => Promise<UpdateOffer | null>;
  /** Downloads the update of the last check and checks its signature; installs nothing. */
  download: () => Promise<void>;
  /** Installs what `download` fetched and starts the new version; it settles only when that fails. */
  install: () => Promise<void>;
}

const isChannel = (value: unknown): value is UpdateChannel =>
  (UPDATE_CHANNELS as readonly unknown[]).includes(value);

export function problemOf(error: unknown): UpdateProblem {
  return (UPDATE_PROBLEMS as readonly unknown[]).includes(error)
    ? (error as UpdateProblem)
    : 'unavailable';
}

/** `undefined` outside the desktop app. */
export function createDesktopUpdater(
  bridge: DesktopBridge = { invoke },
): DesktopUpdater | undefined {
  if (!isTauri()) return undefined;
  return {
    channel: async () => {
      const channel = await bridge.invoke<string>('updater_channel');
      return isChannel(channel) ? channel : 'stable';
    },
    setChannel: (channel) => bridge.invoke('updater_set_channel', { channel }),
    check: () => bridge.invoke<UpdateOffer | null>('updater_check'),
    download: () => bridge.invoke('updater_download'),
    install: () => bridge.invoke('updater_install'),
  };
}
