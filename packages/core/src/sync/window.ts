// SPDX-License-Identifier: AGPL-3.0-only
// Which rows are on devices, for tables where only recent ones are (02-architecture §2.13, §3.3).

export interface SyncWindow {
  /** How long a row stays after its moment. */
  days: number;
  /** How long before its moment a row arrives. Absent: rows of the future are on devices at once. */
  ahead?: number;
}

const DAY_MS = 86_400_000;

/** The moments inside the window, both ends included. Days are 24 hours, so a change of the clock does not matter. */
export function windowEdges({ days, ahead }: SyncWindow, now: Date): { from: Date; until?: Date } {
  const from = new Date(now.getTime() - days * DAY_MS);
  return ahead === undefined ? { from } : { from, until: new Date(now.getTime() + ahead * DAY_MS) };
}

/** For the command that writes the row. `sync.window_sweep` applies the same edges every night. */
export function isInWindow(window: SyncWindow, moment: Date, now: Date): boolean {
  const { from, until } = windowEdges(window, now);
  return moment >= from && (until === undefined || moment <= until);
}
