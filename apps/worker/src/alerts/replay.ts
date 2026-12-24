// SPDX-License-Identifier: AGPL-3.0-only
// Replays a stream of security events through the rule, one run a minute, as the job does (T0.8-20, 06-quality §8.3).
// The replay tests and the alert drill use it; the job runs the same `decide` on rows from Postgres.
import { decide, type FiredAlert, type SecurityEventRow } from './evaluate.js';
import { lookbackMs, type SecurityEventKind, type SecurityRules } from './rules.js';

const MINUTE = 60_000;

export interface ReplayedAlert {
  /** Milliseconds after the start, when the run fired it. */
  at: number;
  rule: string;
  kind: SecurityEventKind;
  deviceId: string | null;
  events: number;
  repeats: number;
}

export interface ReplayOptions {
  /** Events before 0 are history: the first run starts at 0. */
  events: readonly (Omit<SecurityEventRow, 'at'> & { at: number })[];
  /** How long the job runs, in milliseconds. */
  runFor: number;
  system?: boolean;
}

/** Runs the rule every minute from 0 to `runFor` and returns every alert it fired. */
export function replay(
  rules: SecurityRules,
  { events, runFor, system = false }: ReplayOptions,
): ReplayedAlert[] {
  const origin = Date.UTC(2026, 0, 1);
  const rows = events
    .map((event) => ({ ...event, at: new Date(origin + event.at) }))
    .toSorted((a, b) => a.at.getTime() - b.at.getTime());
  const quietSpell = Math.max(
    0,
    ...rules.rows.map(({ fire }) => (fire.type === 'count' ? (fire.firstAfterMs ?? 0) : 0)),
  );
  const fired: (ReplayedAlert & FiredAlert)[] = [];
  let cursor = origin;
  for (let tick = origin + MINUTE; tick <= origin + runFor; tick += MINUTE) {
    const start = cursor - lookbackMs(rules);
    const previousAt: Partial<Record<SecurityEventKind, Date>> = {};
    for (const row of rows) {
      const time = row.at.getTime();
      if (time <= start && time > start - quietSpell) previousAt[row.kind] = row.at;
    }
    const decision = decide({
      rules,
      system,
      from: new Date(cursor),
      to: new Date(tick),
      events: rows.filter(({ at }) => at.getTime() > start && at.getTime() <= tick),
      previousAt,
      recent: fired.filter(({ firedAt }) => tick - firedAt.getTime() < rules.dedupeMs),
    });
    for (const { alert, events: count } of decision.repeats) {
      const known = fired.find(({ id }) => id === alert.id);
      if (known) known.repeats += count;
    }
    for (const alert of decision.fire) {
      fired.push({
        id: String(fired.length),
        firedAt: new Date(tick),
        at: tick - origin,
        rule: alert.rule.id,
        kind: alert.kind,
        deviceId: alert.deviceId,
        events: alert.events,
        repeats: 0,
      });
    }
    cursor = tick;
  }
  return fired.map(({ at, rule, kind, deviceId, events: count, repeats }) => ({
    at,
    rule,
    kind,
    deviceId,
    events: count,
    repeats,
  }));
}
