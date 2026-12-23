// SPDX-License-Identifier: AGPL-3.0-only
// Request limits of sign-in (F0.4, 02-architecture §4.5): in memory, because one API process serves everybody. Limits on
// failed codes are counted in the database instead, so a restart cannot reset them.

export interface Limit {
  max: number;
  windowSeconds: number;
}

export interface Verdict {
  allowed: boolean;
  /** Whole seconds until the oldest counted request leaves the window. */
  retryAfterSeconds: number;
}

/** Counts requests per key in a sliding window. A refused request is not counted. */
export class SlidingWindowLimiter {
  private readonly hits = new Map<string, number[]>();

  constructor(private readonly limit: Limit) {}

  take(key: string, now: Date): Verdict {
    const end = now.getTime();
    const start = end - this.limit.windowSeconds * 1000;
    const recent = (this.hits.get(key) ?? []).filter((at) => at > start);
    if (recent.length >= this.limit.max) {
      this.hits.set(key, recent);
      const oldest = recent[0] ?? end;
      return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((oldest - start) / 1000)) };
    }
    recent.push(end);
    this.hits.set(key, recent);
    this.prune(start);
    return { allowed: true, retryAfterSeconds: 0 };
  }

  /** Keys without a recent request go, so the map does not grow with every address that ever asked. */
  private prune(start: number): void {
    if (this.hits.size < 10_000) return;
    for (const [key, times] of this.hits) {
      if ((times.at(-1) ?? 0) <= start) this.hits.delete(key);
    }
  }
}
