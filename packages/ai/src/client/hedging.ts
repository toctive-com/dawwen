// SPDX-License-Identifier: AGPL-3.0-only
// When a second request is sent because the first is slow (03-ai §2.1 rule 3). Kept in the process: what the calls of
// this process measure, and what `readHedgeHistory()` loads from `ai_usage` at the start.

export interface HedgingOptions {
  /** Milliseconds since 1970. */
  now?: () => number;
  /** Latencies kept per task and model. */
  window?: number;
  /** Fewer latencies than this give no p90, so no second request. */
  minSamples?: number;
  /** The earliest moment for a second request. */
  floorMs?: number;
  /** The share of the calls of a task on one day that may send a second request. */
  maxShare?: number;
}

/** What `ai_usage` says, to begin with. `today`: the calls and second requests of the current day of Cairo. */
export interface HedgeHistory {
  latencies: readonly { task: string; model: string; latencyMs: number }[];
  today: readonly { task: string; calls: number; hedged: number }[];
}

export interface Hedging {
  /** A call of a task that may hedge. Counts it for today's share. */
  call: (task: string) => void;
  /** When to send the second request, in ms after the first; undefined when the p90 is not known yet. */
  delayMs: (task: string, model: string) => number | undefined;
  /** Asks to send a second request now. False when the share of today is reached. */
  claim: (task: string) => boolean;
  /** The latency of a call that answered. */
  observe: (task: string, model: string, latencyMs: number) => void;
  seed: (history: HedgeHistory) => void;
}

/** The day of Cairo, like the budgets and the reports. */
const dayOf = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' });

export function createHedging(options: HedgingOptions = {}): Hedging {
  const { now = Date.now, window = 200, minSamples = 20, floorMs = 2000, maxShare = 0.1 } = options;
  const latencies = new Map<string, number[]>();
  const counts = new Map<string, { day: string; calls: number; hedged: number }>();

  const countOf = (task: string) => {
    const day = dayOf.format(now());
    let count = counts.get(task);
    if (count?.day !== day) {
      count = { day, calls: 0, hedged: 0 };
      counts.set(task, count);
    }
    return count;
  };
  const observe = (task: string, model: string, latencyMs: number) => {
    if (!Number.isFinite(latencyMs) || latencyMs < 0) return;
    const key = `${task} ${model}`;
    const list = latencies.get(key) ?? [];
    list.push(latencyMs);
    if (list.length > window) list.splice(0, list.length - window);
    latencies.set(key, list);
  };

  return {
    call: (task) => {
      countOf(task).calls += 1;
    },
    delayMs: (task, model) => {
      const list = latencies.get(`${task} ${model}`);
      if (!list || list.length < minSamples) return undefined;
      const sorted = [...list].sort((a, b) => a - b);
      // Nearest rank: the smallest latency that 90 % of the calls did not exceed.
      const p90 = sorted[Math.ceil(0.9 * sorted.length) - 1] ?? 0;
      return Math.max(floorMs, p90);
    },
    claim: (task) => {
      const count = countOf(task);
      // The share after this one, so it never goes over.
      if (count.hedged + 1 > maxShare * count.calls) return false;
      count.hedged += 1;
      return true;
    },
    observe,
    seed: ({ latencies: rows, today }) => {
      for (const { task, model, latencyMs } of rows) observe(task, model, latencyMs);
      for (const { task, calls, hedged } of today) {
        const count = countOf(task);
        count.calls += calls;
        count.hedged += hedged;
      }
    },
  };
}
