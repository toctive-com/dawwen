// SPDX-License-Identifier: AGPL-3.0-only
// The triggers the worker evaluates, one per `nudge_rules.kind` (E3 F3.7 Behavior 1). Features register theirs in
// `NUDGE_TRIGGERS`: `deadline_risk` and `review_inbox` (T3.7-05), the rituals and the other kinds with their features.
import { type NudgeKind, nudgeKindSchema } from '@dawwen/core';
import { DEFAULT_GRACE_MINUTES, type NudgeTrigger, nudgeScheduleSchema } from './trigger.js';

/** The triggers of the running worker. */
export const NUDGE_TRIGGERS: readonly NudgeTrigger[] = [];

export class TriggerRegistry {
  private readonly byKind = new Map<NudgeKind, NudgeTrigger>();

  constructor(triggers: readonly NudgeTrigger[] = NUDGE_TRIGGERS) {
    for (const trigger of triggers) this.register(trigger);
  }

  /** Adds a trigger. Its kind must be a `nudge_rules` kind that no other trigger serves, and its schedule valid. */
  register(trigger: NudgeTrigger): void {
    const kind = nudgeKindSchema.safeParse(trigger.kind);
    if (!kind.success) throw new TypeError(`Not a nudge kind: ${String(trigger.kind)}`);
    if (this.byKind.has(kind.data)) throw new Error(`Two triggers for the nudge kind ${kind.data}`);
    if (!nudgeScheduleSchema.safeParse(trigger.schedule).success)
      throw new TypeError(`The schedule of the nudge kind ${kind.data} is not valid`);
    const grace = trigger.graceMinutes ?? DEFAULT_GRACE_MINUTES;
    if (!Number.isInteger(grace) || grace < 0)
      throw new TypeError(
        `The grace of the nudge kind ${kind.data} is not a whole number of minutes`,
      );
    this.byKind.set(kind.data, trigger);
  }

  /** The trigger of a kind, or undefined when none is registered (any more). */
  get(kind: string): NudgeTrigger | undefined {
    const parsed = nudgeKindSchema.safeParse(kind);
    return parsed.success ? this.byKind.get(parsed.data) : undefined;
  }

  kinds(): NudgeKind[] {
    return [...this.byKind.keys()];
  }
}
