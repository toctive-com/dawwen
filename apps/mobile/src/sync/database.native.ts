// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Phones have no sync yet: PowerSync's React Native SDK, its SQLite and SQLCipher come with the device leg of SPIKE-01
 * (docs/spikes/SPIKE-01.md, T0.5-12). Until then each phone keeps its own theme and language.
 */
export function openDatabase(_userId: string): Promise<undefined> {
  return Promise.resolve(undefined);
}
