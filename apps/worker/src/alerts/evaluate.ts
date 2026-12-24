// SPDX-License-Identifier: AGPL-3.0-only
// Decides which security alerts fire (06-quality §8.3). Pure, so that the job and the replay tests share it.
import type { SecurityEventKind, SecurityRow, SecurityRules } from './rules.js';

export interface SecurityEventRow {
  kind: SecurityEventKind;
  device_id: string | null;
  at: Date;
  detail: Record<string, unknown>;
  ip_hash?: Buffer | null;
}

/** An alert that the rules ask for, before dedupe. */
export interface Candidate {
  rule: SecurityRow;
  kind: SecurityEventKind;
  /** Null: about the tenant, not one device. */
  deviceId: string | null;
  firstEventAt: Date;
  lastEventAt: Date;
  /** The events that make it fire. */
  events: number;
  /** Of those, the ones in the evaluated span: what a deduped alert adds to its repeats. */
  newEvents: number;
  ipHash: Buffer | null;
}

/** An alert that fired earlier, as far as dedupe needs it. */
export interface FiredAlert {
  id: string;
  kind: SecurityEventKind;
  deviceId: string | null;
  firedAt: Date;
}

export interface DecideInput {
  rules: SecurityRules;
  /** The system tenant counts with `system_count`. */
  system: boolean;
  /** The span that this run evaluates: events after `from` and up to `to` are new. */
  from: Date;
  to: Date;
  /** Every event of the watched kinds after `from − lookbackMs(rules)` and up to `to`. */
  events: readonly SecurityEventRow[];
  /** For rows with `or_first_after`: the last event of each kind before the loaded events, if there is one. */
  previousAt: Partial<Record<SecurityEventKind, Date>>;
  /** Alerts fired within `dedupeMs` before `to`. */
  recent: readonly FiredAlert[];
}

export interface Decision {
  fire: Candidate[];
  /** Deduped candidates: their new events count as repeats of the alert that already went out. */
  repeats: { alert: FiredAlert; events: number }[];
}

const keyOf = (kind: string, deviceId: string | null) => `${kind} ${deviceId ?? '-'}`;

function matches(row: SecurityRow, event: SecurityEventRow): boolean {
  return Object.entries(row.match ?? {}).every(([key, value]) => event.detail[key] === value);
}

function candidate(
  row: SecurityRow,
  kind: SecurityEventKind,
  deviceId: string | null,
  events: SecurityEventRow[],
  from: Date,
): Candidate {
  const first = events[0];
  const last = events.at(-1);
  if (!first || !last) throw new Error('A candidate needs events');
  return {
    rule: row,
    kind,
    deviceId,
    firstEventAt: first.at,
    lastEventAt: last.at,
    events: events.length,
    newEvents: events.filter(({ at }) => at > from).length,
    ipHash: last.ip_hash ?? null,
  };
}

function groupBy<T>(values: readonly T[], key: (value: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const value of values) {
    const name = key(value);
    groups.set(name, [...(groups.get(name) ?? []), value]);
  }
  return groups;
}

/** What the rules of one tenant ask for in (from, to]. */
export function evaluate({
  rules,
  system,
  from,
  to,
  events,
  previousAt,
}: Omit<DecideInput, 'recent'>): Candidate[] {
  const sorted = events
    .filter(({ at }) => at <= to)
    .toSorted((a, b) => a.at.getTime() - b.at.getTime());
  return rules.rows.flatMap((row) =>
    row.kinds.flatMap((kind): Candidate[] => {
      const ofKind = sorted.filter((event) => event.kind === kind && matches(row, event));
      const { fire } = row;
      if (fire.type === 'each') {
        const fresh = ofKind.filter(({ at }) => at > from);
        return [...groupBy(fresh, ({ device_id }) => device_id ?? '-')].map(([, group]) =>
          candidate(row, kind, group[0]?.device_id ?? null, group, from),
        );
      }
      const inWindow = ofKind.filter(({ at }) => at.getTime() > to.getTime() - fire.withinMs);
      const threshold = system ? fire.systemCount : fire.count;
      if (inWindow.length >= threshold && inWindow.some(({ at }) => at > from)) {
        return [candidate(row, kind, null, inWindow, from)];
      }
      if (fire.firstAfterMs === undefined) return [];
      // The first event after a quiet spell: the earliest new one, compared with the one before it.
      const index = ofKind.findIndex(({ at }) => at > from);
      const first = ofKind[index];
      if (!first) return [];
      const before = ofKind[index - 1]?.at ?? previousAt[kind];
      const quiet = !before || first.at.getTime() - before.getTime() >= fire.firstAfterMs;
      return quiet ? [candidate(row, kind, null, [first], from)] : [];
    }),
  );
}

/** Applies dedupe: one alert per kind and device within `dedupeMs`. */
export function decide(input: DecideInput): Decision {
  const { rules, to, recent } = input;
  const latest = new Map<string, FiredAlert>();
  for (const alert of recent) {
    if (to.getTime() - alert.firedAt.getTime() >= rules.dedupeMs) continue;
    const key = keyOf(alert.kind, alert.deviceId);
    const known = latest.get(key);
    if (!known || known.firedAt < alert.firedAt) latest.set(key, alert);
  }
  const decision: Decision = { fire: [], repeats: [] };
  for (const found of evaluate(input)) {
    const alert = latest.get(keyOf(found.kind, found.deviceId));
    if (!alert) decision.fire.push(found);
    else if (found.newEvents > 0) decision.repeats.push({ alert, events: found.newEvents });
  }
  return decision;
}
