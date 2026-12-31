// SPDX-License-Identifier: AGPL-3.0-only
// `devices.locale` of the signed-in device (T0.3-04): the language that the server's mails and pushes to it use.
import { localeSchema } from '@dawwen/core/enums';
import type { Locale } from '@dawwen/i18n';
import { unsentLocaleStore } from './unsent-locale';

const FIRST_PAUSE_MS = 5_000;
const LONGEST_PAUSE_MS = 300_000;

/** Kept across a reload or a restart of the app, per device. A store that fails keeps it only while the app runs. */
const storage = (deviceId: string) => {
  const store = unsentLocaleStore(deviceId);
  return {
    read: (): Locale | undefined => {
      try {
        return localeSchema.safeParse(store.read()).data;
      } catch {
        return undefined;
      }
    },
    write: (locale: Locale | undefined): void => {
      try {
        store.write(locale ?? null);
      } catch {
        // See above.
      }
    },
  };
};

/**
 * Sends the language of this device until the server confirms it: again after a growing pause, at once when the stream
 * comes back, and after a reload. A newer language replaces one not yet sent.
 */
export class DeviceLanguage {
  private pending: Locale | undefined;
  private pause = FIRST_PAUSE_MS;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private stopped = false;
  private readonly kept: ReturnType<typeof storage>;

  constructor(
    deviceId: string,
    private readonly setLocale: (locale: Locale) => Promise<void>,
  ) {
    this.kept = storage(deviceId);
    this.pending = this.kept.read();
  }

  /** Sends what an earlier run could not. */
  resume(): void {
    if (this.pending) this.attempt(this.pending);
  }

  send(locale: Locale): void {
    this.pending = locale;
    this.kept.write(locale);
    this.pause = FIRST_PAUSE_MS;
    this.attempt(locale);
  }

  /** The connection is back: no need to wait for the pause. */
  retryNow(): void {
    if (this.pending) this.attempt(this.pending);
  }

  stop(): void {
    this.stopped = true;
    clearTimeout(this.timer);
  }

  private attempt(locale: Locale): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (this.stopped) return;
    this.setLocale(locale).then(
      () => {
        if (this.pending !== locale) return;
        this.pending = undefined;
        this.kept.write(undefined);
      },
      () => {
        if (this.stopped || this.pending !== locale || this.timer) return;
        this.timer = setTimeout(() => this.attempt(locale), this.pause);
        this.pause = Math.min(this.pause * 2, LONGEST_PAUSE_MS);
      },
    );
  }
}
