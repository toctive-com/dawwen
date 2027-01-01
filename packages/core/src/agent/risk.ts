// SPDX-License-Identifier: AGPL-3.0-only
// The risk levels of agent tools (02-architecture §5.3) and the bulk threshold, in core so that both the pre-turn
// predictor here (`predict-tier.ts`, E3 F3.2 Behavior 5a) and the tool registry of `@dawwen/agent-tools` read one
// definition: core imports no other package (02 §1 rule 1), so the constants cannot live in agent-tools.

/** From the least to the most guarded; T0–T3 of 03-ai §7.1. The order is the escalation order. */
export const AGENT_RISKS = Object.freeze(['read', 'write', 'bulk', 'external'] as const);

export type AgentRisk = (typeof AGENT_RISKS)[number];

/** A write of more items than this is `bulk` (02-architecture §5.3, E3 F3.2 Behavior 2 and 5a). */
export const BULK_THRESHOLD = 5;

/** The more guarded of the levels. */
export const maxAgentRisk = (first: AgentRisk, ...rest: readonly AgentRisk[]): AgentRisk =>
  rest.reduce<AgentRisk>(
    (most, risk) => (AGENT_RISKS.indexOf(risk) > AGENT_RISKS.indexOf(most) ? risk : most),
    first,
  );
