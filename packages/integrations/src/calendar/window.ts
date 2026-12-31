// SPDX-License-Identifier: AGPL-3.0-only
/**
 * The server window of imported events (F4.6 Behavior 4: −60 … +180 days) and the one provider cursor that is tied to
 * a window. Graph v1.0 has delta only on `calendarView`, whose range is fixed into the delta token by the first request;
 * as days pass the window slides and the token's range falls behind. Google and CalDAV cursors are not tied to a range
 * (docs/spikes/calendar-providers.md, T4.6-01).
 */

const DAY = 86_400_000;

export const SERVER_WINDOW_PAST_DAYS = 60;
export const SERVER_WINDOW_FUTURE_DAYS = 180;

/** Re-baseline a Graph delta once its range has fallen this many days behind the server window. */
export const GRAPH_REBASELINE_SLACK_DAYS = 7;

export interface TimeRange {
  readonly start: Date;
  readonly end: Date;
}

/** The server window around `now`, from UTC midnight to UTC midnight so that one day gives one range. */
export function serverWindow(now: Date): TimeRange {
  const midnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return {
    start: new Date(midnight - SERVER_WINDOW_PAST_DAYS * DAY),
    end: new Date(midnight + SERVER_WINDOW_FUTURE_DAYS * DAY),
  };
}

/**
 * True when the range baked into a Graph delta token no longer covers enough of the window: its end is more than the
 * slack behind the window's end (new far-future events would be missed), or its start lies after the window's start.
 * The job then starts a new `calendarView/delta` for `serverWindow(now)` and mark-and-sweeps, as for a lost cursor.
 */
export function graphDeltaNeedsRebaseline(
  tokenRange: TimeRange,
  now: Date,
  slackDays: number = GRAPH_REBASELINE_SLACK_DAYS,
): boolean {
  const window = serverWindow(now);
  if (tokenRange.start.getTime() > window.start.getTime()) return true;
  return window.end.getTime() - tokenRange.end.getTime() > slackDays * DAY;
}
