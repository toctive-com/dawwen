// SPDX-License-Identifier: AGPL-3.0-only
// The risk levels of agent tools (02-architecture §5.3) and the tiers of 03-ai §7.1 they map to one to one. T4
// ("forbidden to agent") is not a risk level: such an operation is never a tool at all.

/** From the least to the most guarded. The order is the escalation order. */
export const RISKS = Object.freeze(['read', 'write', 'bulk', 'external'] as const);

export type Risk = (typeof RISKS)[number];

/** 03-ai §7.1: T0 = read, T1 = write, T2 = bulk, T3 = external. */
export const TIER_OF_RISK: Readonly<Record<Risk, 'T0' | 'T1' | 'T2' | 'T3'>> = Object.freeze({
  read: 'T0',
  write: 'T1',
  bulk: 'T2',
  external: 'T3',
});

/** A write of more items than this is `bulk` (02-architecture §5.3, E3 F3.2 Behavior 2). */
export const BULK_THRESHOLD = 5;

export const isRisk = (value: unknown): value is Risk =>
  typeof value === 'string' && (RISKS as readonly string[]).includes(value);

/** The more guarded of the levels. */
export const maxRisk = (first: Risk, ...rest: readonly Risk[]): Risk =>
  rest.reduce<Risk>(
    (most, risk) => (RISKS.indexOf(risk) > RISKS.indexOf(most) ? risk : most),
    first,
  );

/** `bulk` for a count of items above `BULK_THRESHOLD`, otherwise `base`. */
export const bulkAbove = (count: number, base: Risk = 'write'): Risk =>
  count > BULK_THRESHOLD ? maxRisk(base, 'bulk') : base;

/** How many different entities a list of handles names: a handle given twice is one item, for the risk and the preview. */
export const distinctCount = (handles: readonly string[]): number => new Set(handles).size;
