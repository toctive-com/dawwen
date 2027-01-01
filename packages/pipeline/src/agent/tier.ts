// SPDX-License-Identifier: AGPL-3.0-only
// The pre-turn tool-tier predictor of E3 F3.2 Behavior 5a (T3.2-19) bound to its data: `createTierPredictor` of core,
// the cue words (`AGENT_CUES`) and the Franco detector of `packages/i18n`, and the Egyptian date scanner. The agent
// runner (T3.1-01) calls `predictTurnTier` before step 1 with the owner's typed or dictated message only (F3.1
// Behavior 1a); tier selection (F3.1 Behavior 2a rules 1–2) and the tainted `external` unlock read its result.
import {
  createTierPredictor,
  type FrancoAlias,
  type PredictTierInput,
  type TierPrediction,
} from '@dawwen/core';
import { AGENT_CUES } from '@dawwen/i18n';
import { egyptianDates } from '../lexicon/egyptian.js';
import { renderFranco } from '../text/franco.js';

const LATIN = /\p{Script=Latin}/u;
const ARABIC = /\p{Script=Arabic}/u;

/**
 * The Latin and Franco spellings of the tenant's people and workspaces as their Arabic name, so the Franco step of the
 * pre-pass writes "ab3at le 7assan" as «ابعت لـ حسن» (F2.2 Behavior 2a (ii)). The first Arabic spelling is the name.
 */
function francoAliasesOf(input: PredictTierInput): FrancoAlias[] {
  return [...(input.people ?? []), ...(input.workspaces ?? [])].flatMap(({ names }) => {
    const arabic = names.find((name) => ARABIC.test(name));
    return arabic
      ? names.filter((name) => LATIN.test(name)).map((alias) => ({ alias, arabic }))
      : [];
  });
}

const predict = createTierPredictor({
  words: AGENT_CUES,
  dates: egyptianDates,
  renderFranco: (text, input) => renderFranco(text, { aliases: francoAliasesOf(input) }).text,
});

/**
 * Predicts the tier of an agent turn from the owner's own message (F3.2 Behavior 5a): `{planning, tier, cues}`. Pass
 * the typed or dictated text only; pasted, dropped, shared and attached parts, tool results and history never go in.
 */
export const predictTurnTier = (input: PredictTierInput): TierPrediction => predict(input);
